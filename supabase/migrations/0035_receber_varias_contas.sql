-- Casa Herbert — receber várias vendas em aberto de uma vez.
--
-- Caso de origem: penteado em dois dias. O de ontem ficou em aberto e a cliente paga
-- os dois hoje, num pagamento só.
--
-- Cada venda continua separada e ganha o próprio lançamento no caixa (com sale_id), para
-- comissão, cancelamento e extrato seguirem valendo por venda. O valor quita da mais
-- antiga para a mais nova; se não cobrir tudo, o resto da última fica em aberto.
-- O ID do comprovante vai em todos os lançamentos e é conferido uma vez só.

-- Interna: confere e grava. Erro vira exceção P0001, para quem chama desfazer tudo.
create or replace function public.settle_open_sales(
  p_sale_ids uuid[], p_amount_cents int, p_method payment_method, p_date date,
  p_receipt_txid text, p_installments int
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_sale record;
  v_left int := p_amount_cents;
  v_pay  int;
  v_owed int;
begin
  perform 1 from public.sales where id = any(p_sale_ids) order by id for update;

  if (select count(*) from public.sales where id = any(p_sale_ids))
     <> (select count(distinct x) from unnest(p_sale_ids) x) then
    raise exception 'Venda não encontrada.';
  end if;
  if exists (select 1 from public.sales where id = any(p_sale_ids) and status <> 'open') then
    raise exception 'Uma das contas escolhidas já não está em aberto. Atualize a tela.';
  end if;
  if exists (select 1 from public.sales where id = any(p_sale_ids) and customer_id is null)
     or (select count(distinct customer_id) from public.sales where id = any(p_sale_ids)) <> 1 then
    raise exception 'Só dá para juntar contas do mesmo cliente.';
  end if;
  if p_method is null then
    raise exception 'Informe a forma de pagamento.';
  end if;
  if p_installments is not null and (p_installments < 1 or p_installments > 24) then
    raise exception 'Número de parcelas inválido.';
  end if;
  if coalesce(p_installments, 1) > 1 and p_method <> 'cartao_credito' then
    raise exception 'Só o cartão de crédito é parcelado.';
  end if;
  select sum(total_cents - paid_cents) into v_owed from public.sales where id = any(p_sale_ids);
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > v_owed then
    raise exception '%', format('O valor deve ser entre R$ 0,01 e o que falta (R$ %s).',
      replace(to_char(v_owed / 100.0, 'FM9999990.00'), '.', ','));
  end if;

  for v_sale in
    select * from public.sales where id = any(p_sale_ids) order by sale_date, created_at, id
  loop
    v_pay := least(v_left, v_sale.total_cents - v_sale.paid_cents);
    exit when v_pay <= 0;

    insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method,
                                     sale_id, customer_id, receipt_txid, installments)
    values (coalesce(p_date, (now() at time zone 'America/Sao_Paulo')::date), 'in', v_pay, 'recebimento',
            'Recebimento: ' || coalesce((select string_agg(description, ', ') from public.sale_items where sale_id = v_sale.id), 'venda'),
            p_method, v_sale.id, v_sale.customer_id, nullif(trim(p_receipt_txid), ''),
            case when p_method = 'cartao_credito' then p_installments end);

    update public.sales
      set paid_cents = paid_cents + v_pay,
          payment_method = p_method,
          status = case when paid_cents + v_pay >= total_cents then 'paid'::sale_status else 'open'::sale_status end,
          paid_at = case when paid_cents + v_pay >= total_cents then now() else null end
      where id = v_sale.id;

    v_left := v_left - v_pay;
  end loop;
end $$;

-- Contas a receber: um pagamento para duas ou mais vendas em aberto do mesmo cliente.
create or replace function public.receive_sales_payment(
  p_sale_ids uuid[], p_amount_cents int, p_method payment_method, p_date date,
  p_receipt_txid text default null, p_installments int default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_txid text := nullif(trim(p_receipt_txid), '');
begin
  if v_txid is not null then
    perform pg_advisory_xact_lock(hashtext('receipt:' || v_txid));
    if public.receipt_already_used(v_txid) then
      return jsonb_build_object('ok', false, 'error', 'Este comprovante já foi registrado.');
    end if;
  end if;
  perform public.settle_open_sales(p_sale_ids, p_amount_cents, p_method, p_date, v_txid, p_installments);
  return jsonb_build_object('ok', true);
exception when sqlstate 'P0001' then
  return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;

-- Venda nova (ou atendimento finalizado) + contas em aberto quitadas no mesmo pagamento.
-- p é o do register_sale; p_open_amount_cents é o que a tela mostrou que faltava nelas.
create or replace function public.register_sale_with_open(
  p jsonb, p_sale_ids uuid[], p_open_amount_cents int
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_result jsonb;
  v_txid   text := nullif(trim(p->'payment'->>'receiptTxid'), '');
  v_owed   int;
begin
  -- Antes da venda: o register_sale só confere o comprovante se ela mesma recebe algo.
  if v_txid is not null then
    perform pg_advisory_xact_lock(hashtext('receipt:' || v_txid));
    if public.receipt_already_used(v_txid) then
      return jsonb_build_object('ok', false, 'error', 'Este comprovante já foi registrado.');
    end if;
  end if;

  v_result := public.register_sale(p);
  if not coalesce((v_result->>'ok')::boolean, false) then
    return v_result;
  end if;

  if exists (
    select 1 from public.sales o
    where o.id = any(p_sale_ids)
      and o.customer_id is distinct from (select customer_id from public.sales where id = (v_result->>'saleId')::uuid)
  ) then
    raise exception 'Só dá para juntar contas do mesmo cliente.';
  end if;
  select sum(total_cents - paid_cents) into v_owed
  from (select total_cents, paid_cents from public.sales where id = any(p_sale_ids) for update) s;
  if v_owed is distinct from p_open_amount_cents then
    raise exception 'O valor em aberto mudou. Feche esta tela e abra de novo.';
  end if;

  perform public.settle_open_sales(p_sale_ids, p_open_amount_cents,
    nullif(p->'payment'->>'method', '')::payment_method,
    nullif(p->>'saleDate', '')::date, v_txid,
    nullif(p->'payment'->>'installments', '')::int);
  return v_result;
exception when sqlstate 'P0001' then
  return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;

revoke execute on function public.settle_open_sales(uuid[], int, payment_method, date, text, int) from public, anon, authenticated;
revoke execute on function public.receive_sales_payment(uuid[], int, payment_method, date, text, int) from public, anon, authenticated;
revoke execute on function public.register_sale_with_open(jsonb, uuid[], int) from public, anon, authenticated;
