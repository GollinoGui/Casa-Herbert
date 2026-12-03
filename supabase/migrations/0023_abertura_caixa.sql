-- Casa Herbert — abertura do caixa.
--
-- Abrir = contar o troco da gaveta no começo do dia. O esperado na abertura é o
-- mesmo cálculo da prévia de antes (o que ficou no último fechamento, mais o
-- dinheiro lançado depois dele); a diferença fica registrada e, se a pessoa
-- marcar, vira ajuste no livro-caixa, como no fechamento.
--
-- Caixa aberto = existe abertura depois do último fechamento. Com ele aberto, o
-- fechamento parte do que foi contado na abertura e soma só o dinheiro lançado
-- depois dela. Sem abertura, o fechamento continua igual ao de 0017. Não se abre
-- duas vezes: a segunda abertura é recusada até alguém fechar.

create table public.cash_openings (
  id                  uuid primary key default gen_random_uuid(),
  opening_date        date not null,
  -- null quando nunca houve fechamento: não há com o que comparar.
  expected_cents      int,
  counted_cents       int  not null check (counted_cents >= 0),
  difference_cents    int,
  adjustment_entry_id uuid references public.cash_entries(id),
  notes               text,
  created_at          timestamptz not null default now()
);
create index idx_cash_openings_created on public.cash_openings (created_at desc);

alter table public.cash_closings add column opening_id uuid references public.cash_openings(id);

alter table public.cash_openings enable row level security;
alter table public.cash_openings force row level security;
create policy admin_full_access on public.cash_openings for all using (is_admin()) with check (is_admin());

-- Abertura em vigor (depois do último fechamento), ou nenhuma.
create or replace function public.current_cash_opening() returns public.cash_openings
language sql stable security definer set search_path = public as $$
  select o.*
    from public.cash_openings o
   where o.created_at > coalesce((select max(created_at) from public.cash_closings), '-infinity'::timestamptz)
   order by o.created_at desc
   limit 1;
$$;

create or replace function public.cash_drawer_preview(p_opening_cents int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_prev    record;
  v_open    public.cash_openings;
  v_today   date := (now() at time zone 'America/Sao_Paulo')::date;
  v_opening int;
  v_since   timestamptz;
  v_in      int;
  v_out     int;
begin
  select * into v_prev from public.cash_closings order by created_at desc limit 1;
  v_open := public.current_cash_opening();

  if v_open.id is not null then
    v_opening := v_open.counted_cents;
    v_since := v_open.created_at;
  elsif v_prev.id is not null then
    v_opening := v_prev.counted_cents - v_prev.withdrawn_cents;
    v_since := v_prev.created_at;
  else
    v_opening := greatest(coalesce(p_opening_cents, 0), 0);
  end if;

  select coalesce(sum(amount_cents) filter (where direction = 'in'), 0),
         coalesce(sum(amount_cents) filter (where direction = 'out'), 0)
    into v_in, v_out
    from public.cash_entries
    where payment_method = 'dinheiro'
      and (case when v_since is null then entry_date = v_today else created_at > v_since end);

  return jsonb_build_object(
    'firstClosing', v_open.id is null and v_prev.id is null,
    'previousAt', v_prev.created_at,
    'isOpen', v_open.id is not null,
    'openedAt', v_open.created_at,
    'openingCents', v_opening,
    'cashInCents', v_in,
    'cashOutCents', v_out,
    'expectedCents', v_opening + v_in - v_out
  );
end $$;

-- p: {countedCents, postDifference: bool, notes?}
create or replace function public.open_cash_drawer(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_today    date := (now() at time zone 'America/Sao_Paulo')::date;
  v_counted  int  := (p->>'countedCents')::int;
  v_preview  jsonb;
  v_expected int;
  v_diff     int;
  v_entry_id uuid;
  v_id       uuid;
begin
  perform pg_advisory_xact_lock(hashtext('cash_closing'));
  if v_counted is null or v_counted < 0 then
    return jsonb_build_object('ok', false, 'error', 'Informe quanto tem de troco na gaveta.');
  end if;
  if (public.current_cash_opening()).id is not null then
    return jsonb_build_object('ok', false, 'error', 'O caixa já está aberto. Feche antes de abrir de novo.');
  end if;

  v_preview := public.cash_drawer_preview(0);
  if not (v_preview->>'firstClosing')::boolean then
    v_expected := (v_preview->>'expectedCents')::int;
    v_diff := v_counted - v_expected;
  end if;

  if coalesce((p->>'postDifference')::boolean, false) and coalesce(v_diff, 0) <> 0 then
    insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method)
    values (v_today, case when v_diff > 0 then 'in' else 'out' end::cash_direction, abs(v_diff), 'ajuste',
            case when v_diff > 0 then 'Sobra na abertura do caixa' else 'Falta na abertura do caixa' end, 'dinheiro')
    returning id into v_entry_id;
  end if;

  insert into public.cash_openings (opening_date, expected_cents, counted_cents, difference_cents, adjustment_entry_id, notes)
  values (v_today, v_expected, v_counted, v_diff, v_entry_id, nullif(trim(p->>'notes'), ''))
  returning id into v_id;

  return jsonb_build_object('ok', true, 'openingId', v_id, 'differenceCents', coalesce(v_diff, 0));
end $$;

-- Igual a 0017, mais o vínculo com a abertura em vigor.
create or replace function public.close_cash_drawer(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_preview  jsonb;
  v_today    date := (now() at time zone 'America/Sao_Paulo')::date;
  v_counted  int  := (p->>'countedCents')::int;
  v_withdraw int  := coalesce((p->>'withdrawnCents')::int, 0);
  v_open_id  uuid;
  v_expected int;
  v_diff     int;
  v_entry_id uuid;
  v_id       uuid;
begin
  perform pg_advisory_xact_lock(hashtext('cash_closing'));
  if v_counted is null or v_counted < 0 then
    return jsonb_build_object('ok', false, 'error', 'Informe quanto tem na gaveta.');
  end if;
  if v_withdraw < 0 or v_withdraw > v_counted then
    return jsonb_build_object('ok', false, 'error', 'A retirada não pode passar do que foi contado.');
  end if;

  v_open_id := (public.current_cash_opening()).id;
  v_preview := public.cash_drawer_preview(coalesce((p->>'openingCents')::int, 0));
  v_expected := (v_preview->>'expectedCents')::int;
  v_diff := v_counted - v_expected;

  if coalesce((p->>'postDifference')::boolean, false) and v_diff <> 0 then
    insert into public.cash_entries (entry_date, direction, amount_cents, category, description, payment_method)
    values (v_today, case when v_diff > 0 then 'in' else 'out' end::cash_direction, abs(v_diff), 'ajuste',
            case when v_diff > 0 then 'Sobra no fechamento do caixa' else 'Falta no fechamento do caixa' end, 'dinheiro')
    returning id into v_entry_id;
  end if;

  insert into public.cash_closings (closing_date, opening_cents, cash_in_cents, cash_out_cents, expected_cents,
                                    counted_cents, withdrawn_cents, difference_cents, adjustment_entry_id, notes, opening_id)
  values (v_today, (v_preview->>'openingCents')::int, (v_preview->>'cashInCents')::int, (v_preview->>'cashOutCents')::int,
          v_expected, v_counted, v_withdraw, v_diff, v_entry_id, nullif(trim(p->>'notes'), ''), v_open_id)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'closingId', v_id, 'differenceCents', v_diff);
end $$;

revoke execute on function public.current_cash_opening() from public, anon, authenticated;
revoke execute on function public.cash_drawer_preview(int) from public, anon, authenticated;
revoke execute on function public.open_cash_drawer(jsonb) from public, anon, authenticated;
revoke execute on function public.close_cash_drawer(jsonb) from public, anon, authenticated;
