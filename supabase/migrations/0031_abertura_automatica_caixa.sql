-- Casa Herbert — o caixa abre sozinho na primeira venda.
--
-- Entrada de venda ou recebimento (qualquer forma) com o caixa fechado abre o caixa
-- naquele momento, com o troco que ficou no último fechamento (o esperado, sem
-- diferença). Saída, ajuste, estorno e taxa não abrem: pagar uma conta pelo banco
-- não é abrir o salão. Sem nenhum fechamento nem abertura anterior não abre, porque
-- o troco é desconhecido. Caixa de outro dia esquecido aberto continua aberto: só
-- quem conferiu fecha (o aviso de 0023 segue valendo).
--
-- A abertura nasce 1 ms antes do lançamento: no mesmo now() da transação, o
-- "created_at > abertura" da prévia e do fechamento deixaria a venda de fora.

alter table public.cash_openings add column automatic boolean not null default false;

create or replace function public.cash_entries_auto_open() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_preview  jsonb;
  v_expected int;
  v_counted  int;
begin
  if new.direction <> 'in' or new.category not in ('venda', 'recebimento')
     or new.reversal_of is not null or new.fee_of is not null then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext('cash_closing'));
  if (public.current_cash_opening()).id is not null then
    return new;
  end if;

  v_preview := public.cash_drawer_preview(0);
  if (v_preview->>'firstClosing')::boolean then
    return new;
  end if;

  v_expected := (v_preview->>'expectedCents')::int;
  v_counted := greatest(v_expected, 0);
  insert into public.cash_openings (opening_date, expected_cents, counted_cents, difference_cents, automatic, created_at)
  values ((now() at time zone 'America/Sao_Paulo')::date, v_expected, v_counted, v_counted - v_expected, true,
          now() - interval '1 millisecond');
  return new;
end $$;

create trigger trg_cash_entries_auto_open
  before insert on public.cash_entries
  for each row execute function public.cash_entries_auto_open();
