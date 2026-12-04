-- Casa Herbert — almoço na agenda, contas organizadas por tipo e parcela, taxa da maquininha
-- e conta paga com o saldo do mês anterior.

-- =========================================================
-- 1. Bloqueio "Almoço". O Herbert marca o almoço na agenda todo dia, no horário
-- que der: o horário de atendimento fica corrido e o almoço vira bloqueio.
-- =========================================================
alter type public.block_reason add value if not exists 'lunch' before 'personal';

-- =========================================================
-- 2. Conta a pagar com tipo e parcelas.
--   kind: 'fixa' (vem de recurring_bills), 'variavel' (material, conserto, compra)
--         ou 'investimento' (reforma, equipamento). A tela separa as três.
--   installment_*: compra parcelada (3x de R$ 10) vira uma conta por mês, ligadas
--         pelo grupo. A descrição fica sem o "(1/3)": a tela e o caixa montam.
-- =========================================================
alter table public.payables
  add column kind              text not null default 'variavel' check (kind in ('fixa', 'variavel', 'investimento')),
  add column installment_group uuid,
  add column installment_no    smallint,
  add column installment_total smallint,
  add constraint chk_payables_installment check (
    (installment_group is null and installment_no is null and installment_total is null)
    or (installment_group is not null and installment_total between 2 and 60 and installment_no between 1 and installment_total)
  );

update public.payables set kind = 'fixa' where recurring_bill_id is not null;
create index idx_payables_installment_group on public.payables (installment_group) where installment_group is not null;

create or replace function public.generate_recurring_payables(p_month date) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_first date := date_trunc('month', p_month)::date;
  v_last  date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_count int;
begin
  insert into public.payables (description, category, supplier, amount_cents, due_date, recurring_bill_id, competence, kind)
  select b.description, b.category, b.supplier, b.amount_cents,
         make_date(extract(year from v_first)::int, extract(month from v_first)::int,
                   least(b.due_day, extract(day from v_last)::int)),
         b.id, v_first, 'fixa'
  from public.recurring_bills b
  where b.is_active and b.starts_on <= v_last
  on conflict (recurring_bill_id, competence) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- =========================================================
-- 3. Livro-caixa: saída paga com o saldo do mês anterior e taxa da maquininha.
--   from_reserve: a conta foi paga com o dinheiro que sobrou dos meses anteriores
--         (no banco), não com o que entrou no mês. O saldo total desconta igual;
--         o extrato mostra o resultado do mês sem ela.
--   fee_of: a taxa da maquininha (e o estorno dela) aponta para a entrada que a gerou.
-- =========================================================
alter table public.cash_entries
  add column from_reserve boolean not null default false,
  add column fee_of       uuid references public.cash_entries(id);
create index idx_cash_entries_fee_of on public.cash_entries (fee_of) where fee_of is not null;

drop function public.pay_payable(uuid, int, payment_method, date, boolean);

-- Igual à de 0025, mais p_from_reserve. register_purchase (0012) chama com 4 argumentos.
create function public.pay_payable(
  p_payable_id uuid, p_amount_cents int, p_method payment_method, p_date date,
  p_settle boolean default true, p_from_reserve boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_payable   record;
  v_date      date := coalesce(p_date, (now() at time zone 'America/Sao_Paulo')::date);
  v_remaining int;
begin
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
                                   payable_id, from_reserve)
  values (v_date, 'out', p_amount_cents,
          case when v_payable.purchase_id is not null then 'compra' else 'conta' end,
          v_payable.description || case when v_payable.installment_total is not null
                                        then format(' (%s/%s)', v_payable.installment_no, v_payable.installment_total)
                                        else '' end,
          p_method, p_payable_id, coalesce(p_from_reserve, false));

  return jsonb_build_object('ok', true);
end $$;

-- Igual à de 0025; o estorno leva o from_reserve do pagamento, para o resultado do mês voltar ao que era.
create or replace function public.undo_payable_payment(p_payable_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_payable record;
  v_entry   record;
begin
  select * into v_payable from public.payables where id = p_payable_id for update;
  if v_payable is null or v_payable.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'Conta não encontrada.');
  end if;

  select * into v_entry from public.cash_entries e
  where e.payable_id = p_payable_id and e.reversal_of is null and e.direction = 'out'
    and not exists (select 1 from public.cash_entries r where r.reversal_of = e.id)
  order by e.created_at desc, e.id desc
  limit 1;
  if v_entry is null then
    return jsonb_build_object('ok', false, 'error', 'Esta conta não tem pagamento para desfazer.');
  end if;

  insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method,
                                   payable_id, reversal_of, from_reserve)
  values ((now() at time zone 'America/Sao_Paulo')::date, 'in', v_entry.amount_cents, 'estorno',
          'Estorno: ' || v_entry.description, v_entry.payment_method, p_payable_id, v_entry.id, v_entry.from_reserve);

  update public.payables
    set status = 'open',
        paid_cents = greatest(paid_cents - v_entry.amount_cents, 0),
        amount_cents = case when status = 'paid' then coalesce(original_amount_cents, amount_cents) else amount_cents end,
        original_amount_cents = case when status = 'paid' then null else original_amount_cents end,
        paid_on = null,
        payment_method = null
    where id = p_payable_id;
  return jsonb_build_object('ok', true);
end $$;

-- =========================================================
-- 4. create_payable: lançar uma conta como no programa antigo, numa vez só.
-- p: {kind, description, category, supplier?, amountCents (de cada parcela), dueDate,
--     notes?, installments (1 = à vista), paidNow, method?, paidOn?, fromReserve?}
--   fixa: cria a conta fixa (repete todo mês no dia do vencimento) e a conta deste mês;
--   parcelada: uma conta por mês, no mesmo dia (ou no último dia do mês, se for menor);
--   paidNow: dá baixa na primeira (a única, se não for parcelada).
-- =========================================================
create or replace function public.create_payable(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kind     text := coalesce(nullif(p->>'kind', ''), 'variavel');
  v_desc     text := btrim(coalesce(p->>'description', ''));
  v_category text := coalesce(nullif(btrim(p->>'category'), ''), 'outros');
  v_supplier text := nullif(btrim(coalesce(p->>'supplier', '')), '');
  v_notes    text := nullif(btrim(coalesce(p->>'notes', '')), '');
  v_amount   int  := (p->>'amountCents')::int;
  v_due      date := (p->>'dueDate')::date;
  v_count    int  := coalesce(nullif(p->>'installments', '')::int, 1);
  v_paid     boolean := coalesce((p->>'paidNow')::boolean, false);
  v_method   payment_method := nullif(p->>'method', '')::payment_method;
  v_paid_on  date := coalesce(nullif(p->>'paidOn', '')::date, (now() at time zone 'America/Sao_Paulo')::date);
  v_group    uuid;
  v_bill     uuid;
  v_first    uuid;
  v_id       uuid;
  v_month    date;
  v_last     date;
  v_result   jsonb;
begin
  if v_kind not in ('fixa', 'variavel', 'investimento') then
    return jsonb_build_object('ok', false, 'error', 'Tipo de conta inválido.');
  end if;
  if length(v_desc) < 2 then
    return jsonb_build_object('ok', false, 'error', 'Descreva a conta.');
  end if;
  if v_amount is null or v_amount < 0 then
    return jsonb_build_object('ok', false, 'error', 'Informe o valor.');
  end if;
  if v_due is null then
    return jsonb_build_object('ok', false, 'error', 'Informe o vencimento.');
  end if;
  if v_count < 1 or v_count > 60 then
    return jsonb_build_object('ok', false, 'error', 'Parcelas entre 1 e 60.');
  end if;
  if v_kind = 'fixa' and v_count > 1 then
    return jsonb_build_object('ok', false, 'error', 'Conta fixa não é parcelada: ela já se repete todo mês.');
  end if;
  if v_paid and (v_method is null or v_amount <= 0) then
    return jsonb_build_object('ok', false, 'error', 'Para lançar como paga, informe o valor e a forma de pagamento.');
  end if;

  if v_kind = 'fixa' then
    insert into public.recurring_bills (description, category, supplier, amount_cents, due_day, starts_on)
    values (v_desc, v_category, v_supplier, v_amount, extract(day from v_due)::int, date_trunc('month', v_due)::date)
    returning id into v_bill;
    insert into public.payables (description, category, supplier, amount_cents, due_date, notes, kind,
                                 recurring_bill_id, competence)
    values (v_desc, v_category, v_supplier, v_amount, v_due, v_notes, 'fixa', v_bill, date_trunc('month', v_due)::date)
    returning id into v_first;
  else
    if v_count > 1 then
      v_group := gen_random_uuid();
    end if;
    for i in 1..v_count loop
      v_month := (date_trunc('month', v_due) + (i - 1) * interval '1 month')::date;
      v_last  := (v_month + interval '1 month - 1 day')::date;
      insert into public.payables (description, category, supplier, amount_cents, due_date, notes, kind,
                                   installment_group, installment_no, installment_total)
      values (v_desc, v_category, v_supplier, v_amount,
              make_date(extract(year from v_month)::int, extract(month from v_month)::int,
                        least(extract(day from v_due)::int, extract(day from v_last)::int)),
              v_notes, v_kind, v_group,
              case when v_count > 1 then i end, case when v_count > 1 then v_count end)
      returning id into v_id;
      if i = 1 then
        v_first := v_id;
      end if;
    end loop;
  end if;

  if v_paid then
    v_result := public.pay_payable(v_first, v_amount, v_method, v_paid_on, true, coalesce((p->>'fromReserve')::boolean, false));
    if not coalesce((v_result->>'ok')::boolean, false) then
      raise exception '%', v_result->>'error' using errcode = 'P0001';
    end if;
  end if;

  return jsonb_build_object('ok', true, 'id', v_first);
end $$;

-- =========================================================
-- 5. Taxa da maquininha. Cada forma de pagamento pode ter uma taxa em
-- settings.payment_method_options -> <forma> -> feeBps (349 = 3,49%), menos dinheiro.
-- Toda entrada de venda/recebimento nessa forma lança a saída da taxa junto, e o
-- estorno da entrada estorna a taxa. Mudar a taxa não mexe no que já foi lançado.
-- A taxa não tem sale_id: não entra no "recebido" da venda nem nas comissões.
-- =========================================================
create or replace function public.fn_cash_entries_card_fee() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_option jsonb;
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
  if v_option is null or coalesce(jsonb_typeof(v_option -> 'feeBps'), '') <> 'number' then
    return null;
  end if;
  v_bps := (v_option ->> 'feeBps')::numeric::int;
  if coalesce(v_bps, 0) <= 0 or v_bps > 3000 then
    return null;
  end if;
  v_fee := round(new.amount_cents * v_bps / 10000.0);
  if coalesce(v_fee, 0) <= 0 then
    return null;
  end if;
  v_label := coalesce(nullif(v_option ->> 'label', ''), new.payment_method::text);

  insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method,
                                   customer_id, fee_of)
  values (new.entry_date, 'out', v_fee, 'taxa',
          format('Taxa %s %s%% · %s', v_label, replace(to_char(v_bps / 100.0, 'FM990.00'), '.', ','), new.description),
          new.payment_method, new.customer_id, new.id);
  return null;
end $$;

create trigger trg_cash_entries_card_fee
  after insert on public.cash_entries
  for each row execute function public.fn_cash_entries_card_fee();

revoke execute on function public.pay_payable(uuid, int, payment_method, date, boolean, boolean) from public, anon, authenticated;
revoke execute on function public.create_payable(jsonb) from public, anon, authenticated;
revoke execute on function public.fn_cash_entries_card_fee() from public, anon, authenticated;
