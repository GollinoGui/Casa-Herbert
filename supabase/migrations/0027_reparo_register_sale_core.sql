-- Casa Herbert — reparo: venda sem atendimento falhava no register_sale_core.
--
-- A register_sale de 0019 (hoje register_sale_core, renomeada na 0025) termina com
--   if v_appt_id is not null and v_appointment.status = 'CONFIRMED' then
-- O PL/pgSQL não garante parar no primeiro "false" do AND: numa venda sem
-- atendimento (pacote, venda avulsa) ele lê v_appointment, que nunca foi preenchido,
-- e a venda inteira falha com 'record "v_appointment" is not assigned yet'.
-- Aqui a função é recriada igual, só com esse teste em dois ifs.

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

  if v_appt_id is not null then
    if v_appointment.status = 'CONFIRMED' then
      update public.appointments set status = 'COMPLETED' where id = v_appt_id;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'saleId', v_sale_id);
end $$;

revoke execute on function public.register_sale_core(jsonb) from public, anon, authenticated;
