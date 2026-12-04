-- =========================================================
-- 1. Conta a pagar com pagamento parcial.
--
-- Antes, pay_payable marcava a conta como paga e trocava amount_cents pelo valor
-- pago: pagar R$ 40 de uma conta de R$ 100 sumia com os R$ 60. Agora a tela diz
-- o que é cada pagamento:
--   - parcial (p_settle = false): soma em paid_cents e a conta continua em aberto;
--   - quitar  (p_settle = true):  o que já foi pago + este pagamento vira o valor
--     final da conta (juros ou desconto), e o valor original fica guardado em
--     original_amount_cents para o "desfazer" voltar ao que era.
-- O saldo continua sendo só o livro-caixa: paid_cents é a soma dos pagamentos
-- da conta que não foram estornados, mantida pelas duas funções abaixo.
-- =========================================================
alter table public.payables
  add column paid_cents            int not null default 0 check (paid_cents >= 0),
  add column original_amount_cents int check (original_amount_cents >= 0);

update public.payables set paid_cents = amount_cents where status = 'paid';

-- Editar a conta para menos do que já foi pago seria um saldo negativo escondido.
alter table public.payables add constraint chk_payables_paid_le_amount check (paid_cents <= amount_cents);

-- p_settle tem padrão true: register_purchase (0012) chama com 4 argumentos e quita a compra paga na hora.
drop function public.pay_payable(uuid, int, payment_method, date);

create function public.pay_payable(
  p_payable_id uuid, p_amount_cents int, p_method payment_method, p_date date, p_settle boolean default true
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

  insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method, payable_id)
  values (v_date, 'out', p_amount_cents,
          case when v_payable.purchase_id is not null then 'compra' else 'conta' end,
          v_payable.description, p_method, p_payable_id);

  return jsonb_build_object('ok', true);
end $$;

-- Desfaz só o último pagamento (estorno no caixa). Se ele quitou a conta, ela volta
-- a ficar em aberto com o valor original; os parciais anteriores continuam valendo.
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
                                   payable_id, reversal_of)
  values ((now() at time zone 'America/Sao_Paulo')::date, 'in', v_entry.amount_cents, 'estorno',
          'Estorno: ' || v_entry.description, v_entry.payment_method, p_payable_id, v_entry.id);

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

revoke execute on function public.pay_payable(uuid, int, payment_method, date, boolean) from public, anon, authenticated;
revoke execute on function public.undo_payable_payment(uuid) from public, anon, authenticated;

-- =========================================================
-- 2. Venda não conclui atendimento de dia que ainda não chegou.
--
-- register_sale conclui o atendimento (baixa a receita do estoque e grava a
-- comissão), e aceitava um CONFIRMED de qualquer data. A função de 0019 vira
-- register_sale_core, sem mudança, e register_sale passa a conferir a data antes.
-- Atendimento já feito e não lançado (data passada) continua valendo.
-- =========================================================
alter function public.register_sale(jsonb) rename to register_sale_core;

create function public.register_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_appt_id uuid := nullif(p->>'appointmentId', '')::uuid;
  v_date    date;
begin
  if v_appt_id is not null then
    select appointment_date into v_date from public.appointments where id = v_appt_id;
    if v_date > (now() at time zone 'America/Sao_Paulo')::date then
      return jsonb_build_object('ok', false, 'error', 'Este atendimento é de um dia que ainda não chegou. Finalize no dia do atendimento.');
    end if;
  end if;
  return public.register_sale_core(p);
end $$;

revoke execute on function public.register_sale(jsonb) from public, anon, authenticated;
revoke execute on function public.register_sale_core(jsonb) from public, anon, authenticated;
