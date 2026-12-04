-- Casa Herbert — reparo: register_sale_core e conta a pagar parcial.
--
-- A 0026 troca register_sale por um invólucro que chama register_sale_core, função
-- que nasce na 0025 (renomeando a register_sale de 0019). Se a 0026 rodar num banco
-- sem a 0025, register_sale_core não existe e TODA venda falha (venda avulsa,
-- concluir atendimento e vender pacote).
--
-- Esta migration funciona em qualquer estado (0025 aplicada ou não):
--   1. a parte de conta a pagar da 0025, idempotente;
--   2. register_sale_core com o corpo de 0019 (create or replace).
-- Ordem: 0026 (se ainda não rodou) e depois esta. Com esta aplicada, NÃO rode a
-- 0025: o rename dela transformaria o invólucro em core e a venda chamaria a si mesma.

-- =========================================================
-- 1. Conta a pagar com pagamento parcial (igual à 0025, só que idempotente).
-- =========================================================
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'payables' and column_name = 'paid_cents') then
    alter table public.payables
      add column paid_cents            int not null default 0 check (paid_cents >= 0),
      add column original_amount_cents int check (original_amount_cents >= 0);
    update public.payables set paid_cents = amount_cents where status = 'paid';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_payables_paid_le_amount') then
    alter table public.payables add constraint chk_payables_paid_le_amount check (paid_cents <= amount_cents);
  end if;
end $$;

drop function if exists public.pay_payable(uuid, int, payment_method, date);

create or replace function public.pay_payable(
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

-- =========================================================
-- 2. register_sale_core = a register_sale de 0019, sem mudança.
-- =========================================================
create or replace function public.register_sale_core(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_appointment  record;
  v_product      record;
  v_service      record;
  v_brand        record;
  v_item         jsonb;
  v_type         text;
  v_qty          int;
  v_price        int;
  v_desc         text;
  v_ref          uuid;
  v_sale_id      uuid;
  v_subtotal     int := 0;
  v_discount     int := coalesce((p->>'discountCents')::int, 0);
  v_total        int;
  v_paid         int := 0;
  v_customer_id  uuid := nullif(p->>'customerId', '')::uuid;
  v_appt_id      uuid := nullif(p->>'appointmentId', '')::uuid;
  v_date         date := coalesce(nullif(p->>'saleDate', '')::date, (now() at time zone 'America/Sao_Paulo')::date);
  v_method       payment_method := nullif(p->'payment'->>'method', '')::payment_method;
  v_txid         text := nullif(trim(p->'payment'->>'receiptTxid'), '');
  v_status       sale_status;
  v_sale_prof    uuid := nullif(p->>'professionalId', '')::uuid;
  v_item_prof    uuid;
  v_n_items      int := jsonb_array_length(coalesce(p->'items', '[]'::jsonb));
  v_index        int := 0;
  v_net          int;
  v_allocated    int := 0;
  v_commission   int;
  v_brand_id     uuid;
  v_brand_due    int;
  v_pkg_service  uuid; -- serviço da sessão de pacote, quando a venda é dela
begin
  if v_n_items = 0 then
    return jsonb_build_object('ok', false, 'error', 'Adicione ao menos um item.');
  end if;
  if v_discount < 0 then
    return jsonb_build_object('ok', false, 'error', 'Desconto inválido.');
  end if;

  if v_appt_id is not null then
    select * into v_appointment from public.appointments where id = v_appt_id for update;
    if v_appointment is null then
      return jsonb_build_object('ok', false, 'error', 'Agendamento não encontrado.');
    end if;
    if v_appointment.status not in ('CONFIRMED', 'COMPLETED') then
      return jsonb_build_object('ok', false, 'error', 'Só é possível vender em atendimentos confirmados ou concluídos.');
    end if;
    v_customer_id := v_appointment.customer_id;
    v_sale_prof := coalesce(v_sale_prof, v_appointment.professional_id);
    if v_appointment.customer_package_id is not null then
      v_pkg_service := v_appointment.service_id;
    end if;
  end if;

  if v_sale_prof is not null and not exists (select 1 from public.professionals where id = v_sale_prof) then
    return jsonb_build_object('ok', false, 'error', 'Profissional não encontrado.');
  end if;
  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_item_prof := nullif(v_item->>'professionalId', '')::uuid;
    if v_item_prof is not null and not exists (select 1 from public.professionals where id = v_item_prof) then
      return jsonb_build_object('ok', false, 'error', 'Profissional não encontrado.');
    end if;
  end loop;

  if v_txid is not null then
    perform pg_advisory_xact_lock(hashtext('receipt:' || v_txid));
    if public.receipt_already_used(v_txid) then
      return jsonb_build_object('ok', false, 'error', 'Este comprovante já foi registrado.');
    end if;
  end if;

  -- 1ª passada: valida tudo (estoque inclusive) antes de qualquer escrita.
  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_type := v_item->>'type';
    v_qty := coalesce((v_item->>'quantity')::int, 1);
    if v_qty <= 0 then
      return jsonb_build_object('ok', false, 'error', 'Quantidade inválida.');
    end if;
    if v_type = 'product' then
      select * into v_product from public.products where id = (v_item->>'productId')::uuid for update;
      if v_product is null then
        return jsonb_build_object('ok', false, 'error', 'Produto não encontrado.');
      end if;
      if v_product.stock_quantity < (
        select sum(coalesce((i->>'quantity')::int, 1)) from jsonb_array_elements(p->'items') i
        where i->>'type' = 'product' and i->>'productId' = v_item->>'productId'
      ) then
        return jsonb_build_object('ok', false, 'error', format('Estoque insuficiente para "%s" (restam %s).', v_product.name, v_product.stock_quantity));
      end if;
      v_price := coalesce((v_item->>'unitPriceCents')::int, v_product.price_cents);
    elsif v_type = 'service' then
      select * into v_service from public.services where id = (v_item->>'serviceId')::uuid;
      if v_service is null then
        return jsonb_build_object('ok', false, 'error', 'Serviço não encontrado.');
      end if;
      v_price := coalesce((v_item->>'unitPriceCents')::int, v_service.price_cents);
      if v_price is null then
        return jsonb_build_object('ok', false, 'error', format('Informe o valor de "%s".', v_service.name));
      end if;
    elsif v_type = 'custom' then
      if coalesce(trim(v_item->>'description'), '') = '' then
        return jsonb_build_object('ok', false, 'error', 'Descreva o item avulso.');
      end if;
      v_price := (v_item->>'unitPriceCents')::int;
    else
      return jsonb_build_object('ok', false, 'error', 'Item inválido.');
    end if;
    if v_price is null or v_price < 0 then
      return jsonb_build_object('ok', false, 'error', 'Valor inválido.');
    end if;
    v_subtotal := v_subtotal + v_price * v_qty;
  end loop;

  if v_discount > v_subtotal then
    return jsonb_build_object('ok', false, 'error', 'O desconto é maior que o valor da venda.');
  end if;
  v_total := v_subtotal - v_discount;

  if p ? 'payment' and jsonb_typeof(p->'payment') = 'object' then
    v_paid := coalesce((p->'payment'->>'amountCents')::int, 0);
    if v_paid < 0 or v_paid > v_total then
      return jsonb_build_object('ok', false, 'error', 'O valor pago não pode passar do total.');
    end if;
    if v_paid > 0 and v_method is null then
      return jsonb_build_object('ok', false, 'error', 'Informe a forma de pagamento.');
    end if;
  end if;

  v_status := case when v_paid >= v_total then 'paid' else 'open' end;

  insert into public.sales (appointment_id, customer_id, total_cents, discount_cents, paid_cents, payment_method,
                            notes, status, sale_date, due_date, paid_at, professional_id)
  values (v_appt_id, v_customer_id, v_total, v_discount, v_paid, case when v_paid > 0 then v_method end,
          nullif(trim(p->>'notes'), ''), v_status, v_date,
          case when v_status = 'open' then coalesce(nullif(p->>'dueDate', '')::date, v_date) end,
          case when v_status = 'paid' then now() end, v_sale_prof)
  returning id into v_sale_id;

  -- 2ª passada: grava itens (com comissão) e baixa estoque.
  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_index := v_index + 1;
    v_type := v_item->>'type';
    v_qty := coalesce((v_item->>'quantity')::int, 1);
    v_brand_id := null;
    if v_type = 'product' then
      update public.products set stock_quantity = stock_quantity - v_qty
        where id = (v_item->>'productId')::uuid
        returning * into v_product;
      v_price := coalesce((v_item->>'unitPriceCents')::int, v_product.price_cents);
      v_desc := v_product.name;
      v_ref := v_product.id;
      v_brand_id := v_product.brand_id;
    elsif v_type = 'service' then
      select * into v_service from public.services where id = (v_item->>'serviceId')::uuid;
      v_price := coalesce((v_item->>'unitPriceCents')::int, v_service.price_cents);
      v_desc := v_service.name;
      v_ref := v_service.id;
    else
      v_price := (v_item->>'unitPriceCents')::int;
      v_desc := trim(v_item->>'description');
      v_ref := null;
    end if;

    v_net := case when v_index = v_n_items then v_total - v_allocated
                  when v_subtotal = 0 then 0
                  else round((v_price * v_qty)::numeric * v_total / v_subtotal)::int end;
    v_allocated := v_allocated + v_net;

    v_item_prof := coalesce(nullif(v_item->>'professionalId', '')::uuid, v_sale_prof);
    -- Sessão de pacote: a comissão do serviço vem da sessão (trigger), não da venda.
    if v_item_prof is null or coalesce((v_item->>'noCommission')::boolean, false)
       or (v_type = 'service' and v_ref = v_pkg_service) then
      v_commission := 0;
    else
      v_commission := round(v_net * public.resolve_commission_bps(
        v_item_prof, case when v_type = 'product' then 'product' else 'service' end, v_ref, v_brand_id) / 10000.0)::int;
    end if;

    v_brand_due := 0;
    if v_brand_id is not null then
      select * into v_brand from public.brands where id = v_brand_id;
      if v_brand.is_consigned then
        v_brand_due := v_net - round(v_net * v_brand.commission_bps / 10000.0)::int;
      else
        v_brand_id := null;
      end if;
    end if;

    insert into public.sale_items (sale_id, item_type, ref_id, description, unit_price_cents, quantity, total_cents,
                                   professional_id, commission_cents, brand_id, brand_due_cents, net_cents)
    values (v_sale_id, case when v_type = 'product' then 'product' else 'service' end::sale_item_type,
            v_ref, v_desc, v_price, v_qty, v_price * v_qty,
            v_item_prof, v_commission, v_brand_id, v_brand_due, v_net);
  end loop;

  if v_paid > 0 then
    insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method,
                                     sale_id, customer_id, receipt_txid)
    values (v_date, 'in', v_paid, 'venda',
            coalesce((select string_agg(description, ', ') from public.sale_items where sale_id = v_sale_id), 'Venda'),
            v_method, v_sale_id, v_customer_id, v_txid);
  end if;

  if v_appt_id is not null and v_appointment.status = 'CONFIRMED' then
    update public.appointments set status = 'COMPLETED' where id = v_appt_id;
  end if;

  return jsonb_build_object('ok', true, 'saleId', v_sale_id);
end $$;

revoke execute on function public.pay_payable(uuid, int, payment_method, date, boolean) from public, anon, authenticated;
revoke execute on function public.undo_payable_payment(uuid) from public, anon, authenticated;
revoke execute on function public.register_sale_core(jsonb) from public, anon, authenticated;
