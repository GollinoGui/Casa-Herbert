-- Casa Herbert — de onde saiu o dinheiro de uma saída: caixa (gaveta), conta do banco
-- ou cartão de crédito do Herbert.
--
-- O cartão do Herbert sai do saldo no dia do pagamento (decisão do cliente): a fatura
-- do cartão, quando paga, não é lançada de novo. Não mexe no caixa do dia, que segue
-- contando só payment_method = 'dinheiro' (caixa sempre é dinheiro).

-- Pode rodar de novo: cada passo pula o que já foi feito.
alter table public.cash_entries add column if not exists source text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cash_entries_source_check') then
    alter table public.cash_entries
      add constraint cash_entries_source_check check (source in ('caixa', 'banco', 'cartao_proprio'));
  end if;
end $$;

-- Saídas antigas: a forma dizia a origem. Estornos herdam a do lançamento estornado.
-- A taxa da maquininha é descontada no repasse ao banco, mesmo sendo de crédito.
-- O livro-caixa recusa UPDATE; a trava sai só aqui, para preencher a coluna nova
-- (os valores não mudam).
alter table public.cash_entries disable trigger trg_cash_entries_append_only;
update public.cash_entries set source = case
    when fee_of is not null then 'banco'
    when payment_method = 'dinheiro' then 'caixa'
    when payment_method = 'cartao_credito' then 'cartao_proprio'
    else 'banco' end
  where source is null and direction = 'out' and payment_method is not null and reversal_of is null;
update public.cash_entries r set source = o.source
  from public.cash_entries o
  where r.source is null and r.reversal_of = o.id and o.source is not null;
alter table public.cash_entries enable trigger trg_cash_entries_append_only;

-- Quem não diz a origem (create_payable "já paga", register_purchase, comissões, taxa,
-- despesa avulsa) fica com a da forma; estorno copia a do original.
create or replace function public.fn_cash_entries_source() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.source is null then
    if new.reversal_of is not null then
      select o.source into new.source from public.cash_entries o where o.id = new.reversal_of;
    elsif new.direction = 'out' and new.payment_method is not null then
      new.source := case
        when new.fee_of is not null then 'banco'
        when new.payment_method = 'dinheiro' then 'caixa'
        when new.payment_method = 'cartao_credito' then 'cartao_proprio'
        else 'banco' end;
    end if;
  end if;
  return new;
end $$;

create or replace trigger trg_cash_entries_source
  before insert on public.cash_entries
  for each row execute function public.fn_cash_entries_source();

drop function if exists public.pay_payable(uuid, int, payment_method, date, boolean, boolean);
drop function if exists public.pay_payable(uuid, int, payment_method, date, boolean, boolean, text);

-- Igual à de 0028, mais p_source (null = deduz da forma, pelo trigger acima).
-- Caixa é sempre dinheiro; cartão do Herbert é sempre crédito; banco não é nenhum dos dois.
create function public.pay_payable(
  p_payable_id uuid, p_amount_cents int, p_method payment_method, p_date date,
  p_settle boolean default true, p_from_reserve boolean default false, p_source text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_payable   record;
  v_date      date := coalesce(p_date, (now() at time zone 'America/Sao_Paulo')::date);
  v_remaining int;
begin
  if p_source is not null and (
       p_source not in ('caixa', 'banco', 'cartao_proprio')
       or (p_source = 'caixa' and p_method <> 'dinheiro')
       or (p_source = 'cartao_proprio' and p_method <> 'cartao_credito')
       or (p_source = 'banco' and p_method in ('dinheiro', 'cartao_credito'))) then
    return jsonb_build_object('ok', false, 'error', 'A forma de pagamento não combina com de onde saiu o dinheiro.');
  end if;
  if p_source = 'cartao_proprio' and coalesce(p_from_reserve, false) then
    return jsonb_build_object('ok', false, 'error', 'Pago no cartão não sai do saldo dos meses anteriores.');
  end if;

  select * into v_payable from public.payables where id = p_payable_id for update;
  if v_payable is null then
    return jsonb_build_object('ok', false, 'error', 'Conta não encontrada.');
  end if;
  if v_payable.status <> 'open' then
    return jsonb_build_object('ok', false, 'error', 'Esta conta não está em aberto.');
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Informe o valor pago.');
  end if;

  v_remaining := v_payable.amount_cents - v_payable.paid_cents;
  if not coalesce(p_settle, true) then
    if p_amount_cents >= v_remaining then
      return jsonb_build_object('ok', false, 'error', 'Esse valor quita a conta. Use "Quitar conta".');
    end if;
    update public.payables set paid_cents = paid_cents + p_amount_cents where id = p_payable_id;
  else
    update public.payables
      set status = 'paid',
          original_amount_cents = coalesce(original_amount_cents, amount_cents),
          amount_cents = paid_cents + p_amount_cents,
          paid_cents = paid_cents + p_amount_cents,
          payment_method = p_method,
          paid_on = v_date
      where id = p_payable_id;
  end if;

  insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method,
                                   payable_id, from_reserve, source)
  values (v_date, 'out', p_amount_cents,
          case when v_payable.purchase_id is not null then 'compra' else 'conta' end,
          v_payable.description || case when v_payable.installment_total is not null
                                        then format(' (%s/%s)', v_payable.installment_no, v_payable.installment_total)
                                        else '' end,
          p_method, p_payable_id, coalesce(p_from_reserve, false), p_source);

  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.pay_payable(uuid, int, payment_method, date, boolean, boolean, text) from public, anon, authenticated;
revoke execute on function public.fn_cash_entries_source() from public, anon, authenticated;
