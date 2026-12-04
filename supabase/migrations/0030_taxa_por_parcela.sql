-- Casa Herbert — taxa da maquininha por número de parcelas no cartão de crédito.
--
-- settings.payment_method_options.cartao_credito:
--   feeBps              = à vista (1x), como em 0028;
--   installmentFeesBps  = [2x, 3x, 4x, ...] em centésimos de % (450 = 4,50%).
-- A venda/recebimento no crédito guarda em cash_entries.installments em quantas vezes
-- passou, e a taxa lançada (trg_cash_entries_card_fee) usa a da parcela.

alter table public.cash_entries add column if not exists installments smallint;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cash_entries_installments_check') then
    alter table public.cash_entries
      add constraint cash_entries_installments_check
      check (installments is null or (installments between 1 and 24 and payment_method = 'cartao_credito'));
  end if;
end $$;

-- register_sale_core (0027) grava a entrada da venda sem saber das parcelas. Em vez de
-- reescrever o core, register_sale deixa o número numa variável da transação e este
-- trigger o copia para a entrada de venda no crédito.
create or replace function public.fn_cash_entries_installments() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_setting text := nullif(current_setting('casa.parcelas', true), '');
begin
  if new.installments is null and v_setting is not null
     and new.direction = 'in' and new.category = 'venda' and new.payment_method = 'cartao_credito'
     and new.reversal_of is null then
    new.installments := v_setting::smallint;
  end if;
  if new.payment_method is distinct from 'cartao_credito' then
    new.installments := null;
  end if;
  return new;
end $$;

create or replace trigger trg_cash_entries_installments
  before insert on public.cash_entries
  for each row execute function public.fn_cash_entries_installments();

-- Igual à de 0028, com a taxa escolhida pela parcela. Parcela sem taxa própria na
-- tabela usa a da maior parcela cadastrada (nunca fica sem taxa por esquecimento).
create or replace function public.fn_cash_entries_card_fee() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_option jsonb;
  v_table  jsonb;
  v_n      int;
  v_bps    int;
  v_fee    int;
  v_label  text;
  v_row    record;
begin
  if new.reversal_of is not null then
    for v_row in
      select f.* from public.cash_entries f
      where f.fee_of = new.reversal_of and f.category = 'taxa'
        and not exists (select 1 from public.cash_entries r where r.reversal_of = f.id)
    loop
      insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method,
                                       customer_id, reversal_of, fee_of)
      values (new.entry_date, 'in', v_row.amount_cents, 'estorno', 'Estorno: ' || v_row.description,
              v_row.payment_method, v_row.customer_id, v_row.id, v_row.fee_of);
    end loop;
    return null;
  end if;

  if new.direction <> 'in' or new.category not in ('venda', 'recebimento')
     or new.payment_method is null or new.payment_method = 'dinheiro' then
    return null;
  end if;

  select s.payment_method_options -> (new.payment_method::text) into v_option from public.settings s where s.id = 1;
  if v_option is null then
    return null;
  end if;

  v_n := coalesce(new.installments, 1);
  if v_n > 1 then
    v_table := v_option -> 'installmentFeesBps';
    if jsonb_typeof(v_table) = 'array' and jsonb_array_length(v_table) > 0 then
      v_bps := (v_table ->> least(v_n - 2, jsonb_array_length(v_table) - 1))::numeric::int;
    end if;
  end if;
  if v_bps is null then
    if coalesce(jsonb_typeof(v_option -> 'feeBps'), '') <> 'number' then
      return null;
    end if;
    v_bps := (v_option ->> 'feeBps')::numeric::int;
  end if;
  if coalesce(v_bps, 0) <= 0 or v_bps > 3000 then
    return null;
  end if;
  v_fee := round(new.amount_cents * v_bps / 10000.0);
  if coalesce(v_fee, 0) <= 0 then
    return null;
  end if;
  v_label := coalesce(nullif(v_option ->> 'label', ''), new.payment_method::text)
             || case when v_n > 1 then format(' %sx', v_n) when new.payment_method = 'cartao_credito' then ' à vista' else '' end;

  insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method,
                                   customer_id, fee_of)
  values (new.entry_date, 'out', v_fee, 'taxa',
          format('Taxa %s %s%% · %s', v_label, replace(to_char(v_bps / 100.0, 'FM990.00'), '.', ','), new.description),
          new.payment_method, new.customer_id, new.id);
  return null;
end $$;

-- register_sale de 0026 vira register_sale_credit; o novo register_sale só passa as
-- parcelas adiante. sell_package chama register_sale pelo nome, então também passa.
do $$
begin
  if not exists (select 1 from pg_proc where proname = 'register_sale_credit' and pronamespace = 'public'::regnamespace) then
    alter function public.register_sale(jsonb) rename to register_sale_credit;
  end if;
end $$;

create or replace function public.register_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_n      int := nullif(p->'payment'->>'installments', '')::int;
  v_method text := nullif(p->'payment'->>'method', '');
  v_result jsonb;
begin
  if v_n is not null and (v_n < 1 or v_n > 24) then
    return jsonb_build_object('ok', false, 'error', 'Número de parcelas inválido.');
  end if;
  if v_n is not null and v_n > 1 and v_method is distinct from 'cartao_credito' then
    return jsonb_build_object('ok', false, 'error', 'Só o cartão de crédito é parcelado.');
  end if;
  perform set_config('casa.parcelas', coalesce(v_n::text, ''), true);
  v_result := public.register_sale_credit(p);
  perform set_config('casa.parcelas', '', true);
  return v_result;
end $$;

drop function if exists public.receive_sale_payment(uuid, int, payment_method, date, text);

-- Igual à de 0012, mais p_installments (só no crédito).
create or replace function public.receive_sale_payment(
  p_sale_id uuid, p_amount_cents int, p_method payment_method, p_date date,
  p_receipt_txid text default null, p_installments int default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sale record;
  v_txid text := nullif(trim(p_receipt_txid), '');
begin
  if p_installments is not null and (p_installments < 1 or p_installments > 24) then
    return jsonb_build_object('ok', false, 'error', 'Número de parcelas inválido.');
  end if;
  if coalesce(p_installments, 1) > 1 and p_method is distinct from 'cartao_credito' then
    return jsonb_build_object('ok', false, 'error', 'Só o cartão de crédito é parcelado.');
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if v_sale is null then
    return jsonb_build_object('ok', false, 'error', 'Venda não encontrada.');
  end if;
  if v_sale.status <> 'open' then
    return jsonb_build_object('ok', false, 'error', 'Esta venda não está em aberto.');
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > v_sale.total_cents - v_sale.paid_cents then
    return jsonb_build_object('ok', false, 'error',
      format('O valor deve ser entre R$ 0,01 e o que falta (R$ %s).', replace(to_char((v_sale.total_cents - v_sale.paid_cents) / 100.0, 'FM9999990.00'), '.', ',')));
  end if;
  if p_method is null then
    return jsonb_build_object('ok', false, 'error', 'Informe a forma de pagamento.');
  end if;
  if v_txid is not null then
    perform pg_advisory_xact_lock(hashtext('receipt:' || v_txid));
    if public.receipt_already_used(v_txid) then
      return jsonb_build_object('ok', false, 'error', 'Este comprovante já foi registrado.');
    end if;
  end if;

  insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method,
                                   sale_id, customer_id, receipt_txid, installments)
  values (coalesce(p_date, (now() at time zone 'America/Sao_Paulo')::date), 'in', p_amount_cents, 'recebimento',
          'Recebimento: ' || coalesce((select string_agg(description, ', ') from public.sale_items where sale_id = p_sale_id), 'venda'),
          p_method, p_sale_id, v_sale.customer_id, v_txid,
          case when p_method = 'cartao_credito' then p_installments end);

  update public.sales
    set paid_cents = paid_cents + p_amount_cents,
        payment_method = p_method,
        status = case when paid_cents + p_amount_cents >= total_cents then 'paid'::sale_status else 'open'::sale_status end,
        paid_at = case when paid_cents + p_amount_cents >= total_cents then now() else null end
    where id = p_sale_id;

  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.register_sale(jsonb) from public, anon, authenticated;
revoke execute on function public.register_sale_credit(jsonb) from public, anon, authenticated;
revoke execute on function public.receive_sale_payment(uuid, int, payment_method, date, text, int) from public, anon, authenticated;
revoke execute on function public.fn_cash_entries_installments() from public, anon, authenticated;
revoke execute on function public.fn_cash_entries_card_fee() from public, anon, authenticated;
