-- Casa Herbert — comanda aberta (venda montada e ainda não fechada).
--
-- A cliente pede para separar um shampoo e passa depois: a comanda guarda os itens, imprime para
-- a sacola e pode ganhar mais itens até ela pagar. Não baixa estoque nem mexe em dinheiro: só
-- conta como "separado" (o app desconta do disponível). Fechar passa pelo register_sale de sempre.
--
-- Itens em jsonb, no formato da tela: [{type, refId, description, unitPriceCents, quantity}].
-- Nada no banco lê esses itens; a validação de verdade acontece no register_sale ao fechar.
create table public.sale_drafts (
  id              uuid primary key default gen_random_uuid(),
  customer_id     uuid not null references public.customers(id) on delete cascade,
  items           jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  -- {kind:'amount',cents} ou {kind:'percent',bps}: a porcentagem acompanha os itens novos.
  discount        jsonb,
  professional_id uuid references public.professionals(id) on delete set null,
  pickup_date     date,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index sale_drafts_customer_idx on public.sale_drafts (customer_id);

create trigger trg_sale_drafts_touch_updated_at
  before update on public.sale_drafts
  for each row execute function public.fn_touch_updated_at();

alter table public.sale_drafts enable row level security;

-- Fecha a comanda: registra a venda e apaga a comanda na mesma transação. O `for update` faz o
-- segundo aparelho esperar e, depois, não achar mais a comanda (não cobra duas vezes).
create or replace function public.finish_sale_draft(
  p_draft_id uuid, p jsonb, p_sale_ids uuid[], p_open_amount_cents int
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_result jsonb;
begin
  perform 1 from public.sale_drafts where id = p_draft_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Esta comanda já foi fechada ou excluída. Feche esta tela e confira em Vendas.');
  end if;

  if coalesce(array_length(p_sale_ids, 1), 0) > 0 then
    v_result := public.register_sale_with_open(p, p_sale_ids, p_open_amount_cents);
  else
    v_result := public.register_sale(p);
  end if;

  if coalesce((v_result->>'ok')::boolean, false) then
    delete from public.sale_drafts where id = p_draft_id;
  end if;
  return v_result;
end $$;

revoke execute on function public.finish_sale_draft(uuid, jsonb, uuid[], int) from public, anon, authenticated;
