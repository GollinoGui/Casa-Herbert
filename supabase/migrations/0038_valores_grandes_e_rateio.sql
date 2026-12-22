-- Valores grandes e rateio do desconto (auditoria de 22/12/2026).
--
-- 1. Contas de centavos × pontos-base eram feitas em integer antes de dividir, e estouravam:
--    comissão de 40% num item acima de R$ 5.368,70; taxa da maquininha de 3,49% acima de
--    R$ 61.532,48 (12,90% acima de R$ 16.647,30); repasse de marca consignada; comissão de
--    sessão de pacote. A venda inteira voltava "integer out of range". Agora em numeric.
-- 2. Soma de preço × quantidade acima do teto do integer volta com mensagem, não erro bruto.
-- 3. Rateio do desconto entre os itens (sale_items.net_cents) pelo maior resto: o
--    arredondamento item a item podia deixar o último item negativo e a venda era recusada.
--
-- Só redefine funções (mesma assinatura); nenhum dado muda. Espelhado em src/lib/demo/rpc.ts.

CREATE OR REPLACE FUNCTION public.register_sale_core(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
  v_subtotal     bigint := 0;
  v_gross        bigint[] := '{}';
  v_nets         int[];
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
    v_gross := v_gross || (v_price::bigint * v_qty);
    v_subtotal := v_subtotal + v_price::bigint * v_qty;
  end loop;

  if v_subtotal > 2147483647 then
    return jsonb_build_object('ok', false, 'error', 'O valor da venda passa do limite do sistema (R$ 21.474.836,47). Divida em mais de uma venda.');
  end if;

  if v_discount > v_subtotal then
    return jsonb_build_object('ok', false, 'error', 'O desconto é maior que o valor da venda.');
  end if;
  v_total := (v_subtotal - v_discount)::int;

  -- Rateio do desconto pelo maior resto: cada item fica entre o piso e o teto da sua parte,
  -- nunca negativo nem acima do próprio valor (o arredondamento antigo podia deixar o último
  -- item negativo, ex.: brinde de R$ 0 no fim de uma venda com desconto).
  select array_agg(n order by i) into v_nets from (
    select i, (fl + case when rk <= v_total - sum(fl) over () then 1 else 0 end)::int as n
    from (
      select i, fl, row_number() over (order by exact - fl desc, i) as rk
      from (
        select i, x.exact, floor(x.exact) as fl
        from unnest(v_gross) with ordinality u(g, i)
        cross join lateral (select case when v_subtotal = 0 then 0 else g::numeric * v_total / v_subtotal end as exact) x
      ) a
    ) b
  ) c;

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

    v_net := v_nets[v_index];

    v_item_prof := coalesce(nullif(v_item->>'professionalId', '')::uuid, v_sale_prof);
    -- Sessão de pacote: a comissão do serviço vem da sessão (trigger), não da venda.
    if v_item_prof is null or coalesce((v_item->>'noCommission')::boolean, false)
       or (v_type = 'service' and v_ref = v_pkg_service) then
      v_commission := 0;
    else
      v_commission := round(v_net::numeric * public.resolve_commission_bps(
        v_item_prof, case when v_type = 'product' then 'product' else 'service' end, v_ref, v_brand_id) / 10000.0)::int;
    end if;

    v_brand_due := 0;
    if v_brand_id is not null then
      select * into v_brand from public.brands where id = v_brand_id;
      if v_brand.is_consigned then
        v_brand_due := v_net - round(v_net::numeric * v_brand.commission_bps / 10000.0)::int;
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

CREATE OR REPLACE FUNCTION public.fn_cash_entries_card_fee()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
  v_fee := round(new.amount_cents::numeric * v_bps / 10000.0);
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

CREATE OR REPLACE FUNCTION public.fn_package_session_commission()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $$
declare
  v_value int;
begin
  if new.status = 'COMPLETED' and new.customer_package_id is not null then
    if old.status is distinct from 'COMPLETED' or old.customer_package_id is distinct from new.customer_package_id then
      select session_value_cents into v_value from public.customer_packages where id = new.customer_package_id;
      new.commission_cents := round(coalesce(v_value, 0)::numeric
        * public.resolve_commission_bps(new.professional_id, 'service', new.service_id, null) / 10000.0)::int;
    end if;
  else
    new.commission_cents := 0;
  end if;
  return new;
end $$;

CREATE OR REPLACE FUNCTION public.record_past_package_session(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_pkg     record;
  v_service record;
  v_counts  record;
  v_date    date := nullif(p->>'date', '')::date;
  v_start   time := nullif(p->>'startTime', '')::time;
  v_prof    uuid := nullif(p->>'professionalId', '')::uuid;
  v_notes   text := nullif(trim(p->>'notes'), '');
  v_today   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_id      uuid;
begin
  select * into v_pkg from public.customer_packages where id = nullif(p->>'customerPackageId', '')::uuid for update;
  if v_pkg is null then
    return jsonb_build_object('ok', false, 'error', 'Pacote não encontrado.');
  end if;
  if v_pkg.status <> 'active' then
    return jsonb_build_object('ok', false, 'error', 'Este pacote não está em andamento.');
  end if;
  if v_date is null or v_start is null then
    return jsonb_build_object('ok', false, 'error', 'Informe a data e o horário da sessão.');
  end if;
  if v_date > v_today then
    return jsonb_build_object('ok', false, 'error', 'Essa data ainda não chegou. Para sessão futura, use "Agendar sessões".');
  end if;
  if v_pkg.expires_on is not null and v_date > v_pkg.expires_on then
    return jsonb_build_object('ok', false, 'error',
      format('O pacote vale até %s: a data %s passa disso.', to_char(v_pkg.expires_on, 'DD/MM'), to_char(v_date, 'DD/MM')));
  end if;

  select * into v_counts from public.package_session_counts(v_pkg.id);
  if v_counts.used + v_counts.reserved >= v_pkg.sessions_total then
    return jsonb_build_object('ok', false, 'error',
      'Não sobra sessão livre neste pacote. Se a sessão já estava agendada, abra ela na agenda e conclua por lá.');
  end if;

  select * into v_service from public.services where id = v_pkg.service_id;

  insert into public.appointments (customer_id, service_id, appointment_date, start_time, end_time, status,
                                   price_cents, professional_id, confirmed_at, customer_package_id, admin_notes)
  values (v_pkg.customer_id, v_pkg.service_id, v_date, v_start,
          v_start + make_interval(mins => v_service.duration_minutes), 'COMPLETED',
          v_pkg.session_value_cents, v_prof, now(), v_pkg.id,
          concat_ws(E'\n', 'Sessão registrada depois de feita.', v_notes))
  returning id into v_id;

  -- Mesmo cálculo de fn_package_session_commission (0019), sobre o profissional
  -- já resolvido pelo trigger de profissional padrão (0012).
  update public.appointments a
    set commission_cents = round(v_pkg.session_value_cents::numeric
          * public.resolve_commission_bps(a.professional_id, 'service', a.service_id, null) / 10000.0)::int
    where a.id = v_id;

  if coalesce((p->>'consumeStock')::boolean, false) then
    perform public.consume_service_products(v_pkg.service_id);
  end if;

  perform public.refresh_customer_package_status(v_pkg.id);
  return jsonb_build_object('ok', true, 'appointmentId', v_id,
                            'remaining', v_pkg.sessions_total - v_counts.used - 1);
end $$;

CREATE OR REPLACE FUNCTION public.register_purchase(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_item        jsonb;
  v_product     record;
  v_qty         int;
  v_cost        int;
  v_desc        text;
  v_total       bigint := 0;
  v_purchase_id uuid;
  v_payable_id  uuid;
  v_date        date := coalesce(nullif(p->>'purchaseDate', '')::date, (now() at time zone 'America/Sao_Paulo')::date);
  v_supplier    text := nullif(trim(p->>'supplier'), '');
begin
  if jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) = 0 then
    return jsonb_build_object('ok', false, 'error', 'Adicione ao menos um item.');
  end if;

  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_qty := (v_item->>'quantity')::int;
    v_cost := (v_item->>'unitCostCents')::int;
    if v_qty is null or v_qty <= 0 or v_cost is null or v_cost < 0 then
      return jsonb_build_object('ok', false, 'error', 'Quantidade ou custo inválido.');
    end if;
    if nullif(v_item->>'productId', '') is null and coalesce(trim(v_item->>'description'), '') = '' then
      return jsonb_build_object('ok', false, 'error', 'Descreva o item comprado.');
    end if;
    v_total := v_total + v_qty::bigint * v_cost;
  end loop;

  if v_total > 2147483647 then
    return jsonb_build_object('ok', false, 'error', 'O valor da compra passa do limite do sistema (R$ 21.474.836,47). Divida em mais de uma compra.');
  end if;

  insert into public.purchases (supplier, purchase_date, total_cents, notes)
  values (v_supplier, v_date, v_total, nullif(trim(p->>'notes'), ''))
  returning id into v_purchase_id;

  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_qty := (v_item->>'quantity')::int;
    v_cost := (v_item->>'unitCostCents')::int;
    v_desc := nullif(trim(v_item->>'description'), '');
    if nullif(v_item->>'productId', '') is not null then
      update public.products
        set stock_quantity = stock_quantity + v_qty, cost_cents = v_cost
        where id = (v_item->>'productId')::uuid
        returning * into v_product;
      if v_product is null then
        raise exception 'Produto não encontrado.' using errcode = 'P0001';
      end if;
      v_desc := v_product.name;
    end if;
    insert into public.purchase_items (purchase_id, product_id, description, quantity, unit_cost_cents, total_cents)
    values (v_purchase_id, nullif(v_item->>'productId', '')::uuid, v_desc, v_qty, v_cost, v_qty * v_cost);
  end loop;

  insert into public.payables (description, category, supplier, amount_cents, due_date, purchase_id)
  values ('Compra' || coalesce(' — ' || v_supplier, ''), 'compra', v_supplier, v_total,
          coalesce(nullif(p->>'dueDate', '')::date, v_date), v_purchase_id)
  returning id into v_payable_id;

  if coalesce((p->>'paidNow')::boolean, false) and v_total > 0 then
    perform public.pay_payable(v_payable_id, v_total::int, nullif(p->>'method', '')::payment_method, v_date);
  end if;

  return jsonb_build_object('ok', true, 'purchaseId', v_purchase_id);
end $$;
