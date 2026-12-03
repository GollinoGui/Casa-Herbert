-- Cliente arquivado: some das listas, da busca e dos avisos do Início, mas o
-- histórico (agendamentos, vendas, pacotes, caixa) continua ligado à ficha.
-- Excluir de vez só vale para ficha sem histórico (as FKs sem cascade recusam o resto).
alter table public.customers add column archived_at timestamptz;
