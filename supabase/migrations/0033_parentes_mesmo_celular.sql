-- Casa Herbert — parentes no mesmo celular.
--
-- Criança sem celular (ou mãe e filha que dividem o aparelho) ganha ficha própria
-- com o número de outra cliente, depois de quem cadastra confirmar que é parente.
-- O número continua tendo um titular só: o índice único passa a valer só para quem
-- não aponta para ninguém (phone_owner_id null). O parente aponta para o titular,
-- e é o titular que o pedido do site e a create_appointment encontram pelo telefone.
--
-- O trigger garante que o parente tem o mesmo número do titular e que o titular é
-- titular (sem cadeia). Quando o titular troca de celular, os parentes vão junto.

alter table public.customers
  add column phone_owner_id uuid references public.customers (id) on delete restrict,
  add constraint chk_customers_phone_owner_not_self check (phone_owner_id is null or phone_owner_id <> id);

drop index public.uq_customers_normalized_phone;
create unique index uq_customers_normalized_phone on public.customers (normalized_phone) where phone_owner_id is null;
create index idx_customers_phone_owner on public.customers (phone_owner_id) where phone_owner_id is not null;

create or replace function public.customers_check_phone_owner() returns trigger
language plpgsql set search_path = public as $$
declare
  v_owner record;
begin
  if new.phone_owner_id is null then
    return new;
  end if;
  select id, phone, phone_owner_id into v_owner from public.customers where id = new.phone_owner_id;
  if v_owner.id is null or v_owner.phone_owner_id is not null then
    raise exception 'PHONE_OWNER_INVALID';
  end if;
  if public.canonical_phone(v_owner.phone) <> public.canonical_phone(new.phone) then
    raise exception 'PHONE_OWNER_MISMATCH';
  end if;
  if tg_op = 'UPDATE' and exists (select 1 from public.customers where phone_owner_id = new.id) then
    raise exception 'PHONE_OWNER_HAS_RELATIVES';
  end if;
  return new;
end;
$$;

create trigger trg_customers_check_phone_owner
  before insert or update of phone, phone_owner_id on public.customers
  for each row execute function public.customers_check_phone_owner();

create or replace function public.customers_follow_owner_phone() returns trigger
language plpgsql set search_path = public as $$
begin
  update public.customers set phone = new.phone where phone_owner_id = new.id and phone is distinct from new.phone;
  return null;
end;
$$;

create trigger trg_customers_follow_owner_phone
  after update of phone on public.customers
  for each row when (new.phone_owner_id is null and old.phone is distinct from new.phone)
  execute function public.customers_follow_owner_phone();

-- =========================================================
-- create_appointment (a de 0009): o telefone liga o pedido ao titular do número,
-- nunca a um parente que usa o mesmo celular. Resto igual.
-- =========================================================
create or replace function public.create_appointment(
  p_service_id uuid,
  p_date date,
  p_start_time time,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text default null,
  p_notes text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_service        record;
  v_availability   jsonb;
  v_slot           jsonb;
  v_found          boolean := false;
  v_customer_id    uuid;
  v_end_time       time;
  v_appointment_id uuid;
begin
  select * into v_service from public.services where id = p_service_id and is_active;
  if v_service is null then
    return jsonb_build_object('ok', false, 'error', 'Serviço indisponível.');
  end if;

  perform pg_advisory_xact_lock(hashtext(p_date::text));

  v_availability := public.get_available_slots(p_date, p_service_id);
  if not (v_availability->>'bookable')::boolean then
    return jsonb_build_object('ok', false, 'error', 'SLOT_NO_LONGER_AVAILABLE');
  end if;

  for v_slot in select * from jsonb_array_elements(v_availability->'slots') loop
    if (v_slot->>'startTime') = to_char(p_start_time, 'HH24:MI') then
      v_found := true;
    end if;
  end loop;

  if not v_found then
    return jsonb_build_object('ok', false, 'error', 'SLOT_NO_LONGER_AVAILABLE');
  end if;

  select id into v_customer_id from public.customers
    where normalized_phone = public.canonical_phone(p_customer_phone) and phone_owner_id is null;
  if v_customer_id is null then
    insert into public.customers (full_name, phone, email)
    values (p_customer_name, p_customer_phone, nullif(p_customer_email, ''))
    returning id into v_customer_id;
  else
    update public.customers
      set email = coalesce(email, nullif(p_customer_email, ''))
      where id = v_customer_id;
  end if;

  v_end_time := p_start_time + (v_service.duration_minutes || ' minutes')::interval;

  begin
    insert into public.appointments (
      customer_id, service_id, appointment_date, start_time, end_time, status, customer_notes, price_cents
    ) values (
      v_customer_id, p_service_id, p_date, p_start_time, v_end_time, 'PENDING', nullif(p_notes, ''), v_service.price_cents
    ) returning id into v_appointment_id;
  exception when exclusion_violation then
    return jsonb_build_object('ok', false, 'error', 'SLOT_NO_LONGER_AVAILABLE');
  end;

  return jsonb_build_object('ok', true, 'appointmentId', v_appointment_id);
end;
$$;

-- create or replace mantém o grant existente; reforça o revoke de 0007_security_hardening.sql.
revoke execute on function public.create_appointment(uuid, date, time, text, text, text, text) from public, anon, authenticated;
