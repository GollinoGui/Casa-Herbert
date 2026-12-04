-- Casa Herbert — saldo do cliente (crédito).
--
-- Caso de origem: venda de R$ 240, a cliente paga com R$ 250, não há troco e ela
-- não quer Pix de volta. Os R$ 10 ficam guardados para a próxima vinda.
--
-- Regras:
-- - O saldo é a soma de customer_credits (só inserção, como o livro-caixa). Não há
--   coluna de saldo. Ele nunca fica negativo: toda RPC que tira saldo trava o
--   cliente (advisory lock) e confere a soma antes.
-- - Troco guardado é dinheiro de verdade: entra no caixa como lançamento próprio
--   ('saldo_cliente', sem sale_id). Não é receita da venda, então não entra na
--   comissão nem é estornado se a venda for cancelada (o dinheiro é do cliente).
-- - Usar saldo não gera lançamento no caixa (o dinheiro já entrou antes). Conta
--   como recebido da venda: soma em sales.paid_cents e na fração da comissão
--   (commission_lines). Cancelar a venda devolve o saldo usado.
-- - Devolver saldo em dinheiro = saída 'saldo_cliente' no caixa + linha negativa.

create table public.customer_credits (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references public.customers(id),
  amount_cents  int  not null check (amount_cents <> 0), -- + entra no saldo, − sai
  -- troco: troco guardado numa venda | entrada: dinheiro deixado sem venda
  -- uso: pagou venda com saldo | estorno: venda paga com saldo foi cancelada
  -- devolucao: saldo devolvido ao cliente
  kind          text not null check (kind in ('troco', 'entrada', 'uso', 'estorno', 'devolucao')),
  sale_id       uuid references public.sales(id),
  cash_entry_id uuid references public.cash_entries(id),
  description   text not null,
  created_at    timestamptz not null default now()
);
create index idx_customer_credits_customer on public.customer_credits (customer_id);
create index idx_customer_credits_sale on public.customer_credits (sale_id) where sale_id is not null;

create trigger trg_customer_credits_append_only
  before update or delete on public.customer_credits
  for each row execute function public.fn_cash_entries_append_only();

alter table public.customer_credits enable row level security;

create or replace function public.customer_credit_balance(p_customer_id uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount_cents), 0)::int from public.customer_credits where customer_id = p_customer_id;
$$;

-- =========================================================
-- register_sale: payment ganha creditCents (saldo usado) e changeToCreditCents
-- (troco guardado como saldo). amountCents continua sendo só o que entra agora
-- pela forma de pagamento. A venda em si continua no register_sale_core de 0019.
-- =========================================================
create or replace function public.register_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_appt_id   uuid := nullif(p->>'appointmentId', '')::uuid;
  v_customer  uuid := nullif(p->>'customerId', '')::uuid;
  v_date      date;
  v_credit    int  := coalesce((p->'payment'->>'creditCents')::int, 0);
  v_change    int  := coalesce((p->'payment'->>'changeToCreditCents')::int, 0);
  v_amount    int  := coalesce((p->'payment'->>'amountCents')::int, 0);
  v_method    payment_method := nullif(p->'payment'->>'method', '')::payment_method;
  v_result    jsonb;
  v_sale      record;
  v_entry_id  uuid;
  v_core      jsonb := p;
begin
  if v_appt_id is not null then
    select appointment_date, customer_id into v_date, v_customer from public.appointments where id = v_appt_id;
    if v_date > (now() at time zone 'America/Sao_Paulo')::date then
      return jsonb_build_object('ok', false, 'error', 'Este atendimento é de um dia que ainda não chegou. Finalize no dia do atendimento.');
    end if;
  end if;

  if v_credit = 0 and v_change = 0 then
    return public.register_sale_core(p);
  end if;

  if v_credit < 0 or v_change < 0 then
    return jsonb_build_object('ok', false, 'error', 'Valor de saldo inválido.');
  end if;
  if v_customer is null then
    return jsonb_build_object('ok', false, 'error', 'Escolha o cliente: o saldo fica guardado no nome dele.');
  end if;
  if v_change > 0 and (v_amount = 0 or v_method is null) then
    return jsonb_build_object('ok', false, 'error', 'Informe quanto o cliente pagou para guardar o troco.');
  end if;

  perform pg_advisory_xact_lock(hashtext('credit:' || v_customer));
  if v_credit > public.customer_credit_balance(v_customer) then
    return jsonb_build_object('ok', false, 'error',
      format('O cliente tem só R$ %s de saldo.', replace(to_char(public.customer_credit_balance(v_customer) / 100.0, 'FM9999990.00'), '.', ',')));
  end if;

  -- O core grava só o que entrou pela forma de pagamento; sem valor, sem pagamento.
  if v_amount = 0 then
    v_core := p - 'payment';
  end if;

  begin
    v_result := public.register_sale_core(v_core);
    if not coalesce((v_result->>'ok')::boolean, false) then
      return v_result;
    end if;

    select * into v_sale from public.sales where id = (v_result->>'saleId')::uuid for update;

    if v_credit > 0 then
      if v_sale.paid_cents + v_credit > v_sale.total_cents then
        raise exception 'O valor pago com saldo passa do total da venda.' using errcode = 'P0001';
      end if;
      update public.sales
        set paid_cents = paid_cents + v_credit,
            status = case when paid_cents + v_credit >= total_cents then 'paid'::sale_status else 'open'::sale_status end,
            paid_at = case when paid_cents + v_credit >= total_cents then now() end,
            due_date = case when paid_cents + v_credit >= total_cents then null else due_date end
        where id = v_sale.id
        returning * into v_sale;
      insert into public.customer_credits (customer_id, amount_cents, kind, sale_id, description)
      values (v_customer, -v_credit, 'uso', v_sale.id,
              'Usado na venda: ' || coalesce((select string_agg(description, ', ') from public.sale_items where sale_id = v_sale.id), 'venda'));
    end if;

    if v_change > 0 then
      if v_sale.status <> 'paid' then
        raise exception 'Só dá para guardar troco quando a venda fica paga por inteiro.' using errcode = 'P0001';
      end if;
      insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method, customer_id)
      values (v_sale.sale_date, 'in', v_change, 'saldo_cliente', 'Troco guardado como saldo do cliente', v_method, v_customer)
      returning id into v_entry_id;
      insert into public.customer_credits (customer_id, amount_cents, kind, sale_id, cash_entry_id, description)
      values (v_customer, v_change, 'troco', v_sale.id, v_entry_id, 'Troco guardado');
    end if;
  exception when sqlstate 'P0001' then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;

  return v_result;
end $$;

-- =========================================================
-- cancel_sale: a de 0018 vira cancel_sale_core; depois dela, o saldo usado volta.
-- O troco guardado não volta: o dinheiro é do cliente mesmo com a venda cancelada.
-- =========================================================
alter function public.cancel_sale(uuid, text) rename to cancel_sale_core;

create function public.cancel_sale(p_sale_id uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_result   jsonb;
  v_customer uuid;
  v_used     int;
begin
  v_result := public.cancel_sale_core(p_sale_id, p_reason);
  if not coalesce((v_result->>'ok')::boolean, false) then
    return v_result;
  end if;

  for v_customer, v_used in
    select customer_id, -sum(amount_cents)::int from public.customer_credits
    where sale_id = p_sale_id and kind in ('uso', 'estorno')
    group by customer_id
    having sum(amount_cents) < 0
  loop
    insert into public.customer_credits (customer_id, amount_cents, kind, sale_id, description)
    values (v_customer, v_used, 'estorno', p_sale_id, 'Venda cancelada: saldo devolvido');
  end loop;

  return v_result;
end $$;

-- =========================================================
-- adjust_customer_credit: dinheiro deixado sem venda ('in') ou saldo devolvido ('out').
-- p: {customerId, direction: 'in'|'out', amountCents, method, date?, notes?}
-- =========================================================
create or replace function public.adjust_customer_credit(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_customer uuid := nullif(p->>'customerId', '')::uuid;
  v_dir      text := p->>'direction';
  v_amount   int  := coalesce((p->>'amountCents')::int, 0);
  v_method   payment_method := nullif(p->>'method', '')::payment_method;
  v_date     date := coalesce(nullif(p->>'date', '')::date, (now() at time zone 'America/Sao_Paulo')::date);
  v_notes    text := nullif(trim(p->>'notes'), '');
  v_entry_id uuid;
begin
  if v_customer is null or not exists (select 1 from public.customers where id = v_customer) then
    return jsonb_build_object('ok', false, 'error', 'Cliente não encontrado.');
  end if;
  if v_dir not in ('in', 'out') then
    return jsonb_build_object('ok', false, 'error', 'Operação inválida.');
  end if;
  if v_amount <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Informe o valor.');
  end if;
  if v_method is null then
    return jsonb_build_object('ok', false, 'error', 'Informe a forma de pagamento.');
  end if;

  perform pg_advisory_xact_lock(hashtext('credit:' || v_customer));
  if v_dir = 'out' and v_amount > public.customer_credit_balance(v_customer) then
    return jsonb_build_object('ok', false, 'error',
      format('O cliente tem só R$ %s de saldo.', replace(to_char(public.customer_credit_balance(v_customer) / 100.0, 'FM9999990.00'), '.', ',')));
  end if;

  insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method, customer_id)
  values (v_date, v_dir::cash_direction, v_amount, 'saldo_cliente',
          coalesce(v_notes, case when v_dir = 'in' then 'Saldo deixado pelo cliente' else 'Saldo devolvido ao cliente' end),
          v_method, v_customer)
  returning id into v_entry_id;

  insert into public.customer_credits (customer_id, amount_cents, kind, cash_entry_id, description)
  values (v_customer, case when v_dir = 'in' then v_amount else -v_amount end,
          case when v_dir = 'in' then 'entrada' else 'devolucao' end, v_entry_id,
          coalesce(v_notes, case when v_dir = 'in' then 'Deixou dinheiro como saldo' else 'Saldo devolvido' end));

  return jsonb_build_object('ok', true);
end $$;

-- =========================================================
-- commission_lines de 0019: "recebido" da venda agora soma o saldo usado nela.
-- =========================================================
create or replace function public.commission_lines(p_until date)
returns table (kind text, ref_id uuid, sale_id uuid, appointment_id uuid, line_date date,
               description text, base_cents int, full_cents int, earned_base_cents int, earned_cents int)
language sql stable security definer set search_path = public as $$
  with received as (
    select x.sale_id, sum(x.net) as net
    from (
      select e.sale_id, case when e.direction = 'in' then e.amount_cents else -e.amount_cents end as net
      from public.cash_entries e
      where e.sale_id is not null and e.entry_date <= p_until
      union all
      select c.sale_id, -c.amount_cents
      from public.customer_credits c
      where c.sale_id is not null and c.kind in ('uso', 'estorno')
        and (c.created_at at time zone 'America/Sao_Paulo')::date <= p_until
    ) x
    group by x.sale_id
  ),
  -- fração já recebida, entre 0 e 1
  sale_ratio as (
    select s.id, s.sale_date,
           case when s.total_cents = 0 then 1
                else least(greatest(coalesce(r.net, 0), 0), s.total_cents)::numeric / s.total_cents end as ratio
    from public.sales s left join received r on r.sale_id = s.id
  ),
  item_lines as (
    select 'professional'::text as kind, i.professional_id as ref_id, i.sale_id,
           string_agg(i.description, ', ') as description,
           sum(coalesce(i.net_cents, i.total_cents))::int as base_cents, sum(i.commission_cents)::int as full_cents
    from public.sale_items i
    where i.professional_id is not null and i.commission_cents > 0
    group by i.professional_id, i.sale_id
    union all
    select 'brand', i.brand_id, i.sale_id, string_agg(i.description, ', '),
           sum(coalesce(i.net_cents, i.total_cents))::int, sum(i.brand_due_cents)::int
    from public.sale_items i
    where i.brand_id is not null and i.brand_due_cents > 0
    group by i.brand_id, i.sale_id
  )
  select l.kind, l.ref_id, l.sale_id, null::uuid, sr.sale_date, l.description, l.base_cents, l.full_cents,
         round(l.base_cents * sr.ratio)::int, round(l.full_cents * sr.ratio)::int
  from item_lines l join sale_ratio sr on sr.id = l.sale_id
  where sr.sale_date <= p_until
  union all
  select 'professional', a.professional_id, cp.sale_id, a.id, a.appointment_date,
         'Sessão: ' || cp.name, cp.session_value_cents, a.commission_cents,
         round(cp.session_value_cents * sr.ratio)::int, round(a.commission_cents * sr.ratio)::int
  from public.appointments a
  join public.customer_packages cp on cp.id = a.customer_package_id
  join sale_ratio sr on sr.id = cp.sale_id
  where a.status = 'COMPLETED' and a.commission_cents > 0 and a.professional_id is not null
    and a.appointment_date <= p_until;
$$;

revoke execute on function public.customer_credit_balance(uuid) from public, anon, authenticated;
revoke execute on function public.register_sale(jsonb) from public, anon, authenticated;
revoke execute on function public.cancel_sale(uuid, text) from public, anon, authenticated;
revoke execute on function public.cancel_sale_core(uuid, text) from public, anon, authenticated;
revoke execute on function public.adjust_customer_credit(jsonb) from public, anon, authenticated;
revoke execute on function public.commission_lines(date) from public, anon, authenticated;
