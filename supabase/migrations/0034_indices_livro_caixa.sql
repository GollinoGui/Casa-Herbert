-- Casa Herbert — índices do livro-caixa.
--
-- cash_entries só cresce (é só de inserção). Duas buscas frequentes ainda não tinham índice:
-- o caixa (tela, cash_drawer_preview, close_cash_drawer) filtra por created_at desde a
-- abertura ou o último fechamento, e o extrato e os cancelamentos procuram estornos por
-- reversal_of. Só acrescenta índices: não muda dado nem comportamento.

create index if not exists idx_cash_entries_created_at on public.cash_entries (created_at);
create index if not exists idx_cash_entries_reversal_of on public.cash_entries (reversal_of) where reversal_of is not null;
