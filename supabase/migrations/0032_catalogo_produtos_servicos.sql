-- Casa Herbert — catálogo de serviços, produtos e pacotes vindo da planilha
-- "Produtos e serviços" do sistema anterior (106 registros: 30 serviços, 70
-- produtos e 6 pacotes). Só dados, sem mudança de schema. Pode rodar de novo
-- sem duplicar nada.
--
-- 1. Marcas Toctus, Ornat e Casa Herbert Cabeleireiros, como NÃO consignadas
--    (o padrão da tabela é consignada). Se alguma for consignada, marcar em
--    Comissões > Marcas.
-- 2. Serviços pelo slug: o que já existe (ex.: Avaliação Capilar, cortes) tem
--    preço, duração, retorno e ativo atualizados; nome, descrição e foto ficam.
--    Duração 00:00:00 na planilha entrou como 60 min. Preço 0 = sem preço e
--    inativo.
-- 3. Produtos pelo nome (sem diferenciar maiúsculas): o que já existe tem
--    preço, custo, mínimo e marca atualizados, e o ESTOQUE NÃO É TOCADO (as
--    vendas já baixaram). Os novos entram com o estoque da planilha; negativo
--    vira 0. Mínimo de 30 ou mais estava em ml/g e ficou sem aviso.
-- 4. Comissão de cada item vira regra própria para todos os profissionais
--    (commission_rules, scope service/product), só se o item ainda não tem
--    regra "todos". "0.1" da planilha foi lido como 10%.
-- 5. Pacotes em service_packages, sem validade. A sessão usa o serviço base:
--    terapia + laser -> "Terapia Capilar e Lead Terapia (novos atendimentos)";
--    escovas -> "Escova Simples Cabelo Médio". A comissão da sessão é a do
--    serviço base (a linha do pacote não gera comissão, ver 0019).

-- 1. Marcas
insert into public.brands (name, is_consigned, commission_bps)
select v.name, false, 0
from (values
  ('Toctus'),
  ('Ornat'),
  ('Casa Herbert Cabeleireiros')
) as v(name)
where not exists (select 1 from public.brands b where lower(btrim(b.name)) = lower(v.name));

-- 2. Serviços
with v(name, slug, minutes, price_cents, return_days, is_active, pos) as (
  values
  ('Acertar Barba', 'acertar-barba', 30, 3000, null::int, true, 1),
  ('Aplicação de Terapia Capilar 1 Sessão (Cliente Que Já Faz Tratamento)', 'aplicacao-de-terapia-capilar-1-sessao-cliente-que-ja-faz-tratamento', 110, 34000, 30, true, 2),
  ('Avaliação Capilar', 'avaliacao-capilar', 90, 20000, null::int, true, 3),
  ('Avaliação Coloração', 'avaliacao-coloracao', 30, null::int, null::int, false, 4),
  ('Cabelo curto escova', 'cabelo-curto-escova', 60, 6500, null::int, false, 5),
  ('Color Terapia Grandha', 'color-terapia-grandha', 120, 22000, null::int, true, 6),
  ('Coloração cabelo curto', 'coloracao-cabelo-curto', 60, 16000, null::int, true, 7),
  ('Coloração Cabelo Médio', 'coloracao-cabelo-medio', 60, 22000, null::int, true, 8),
  ('Coloração Feminino super Longo', 'coloracao-feminino-super-longo', 140, 26000, null::int, true, 9),
  ('Coloração masculina', 'coloracao-masculina', 70, 13000, null::int, true, 10),
  ('Corte Feminino', 'corte-feminino', 95, 17000, null::int, true, 11),
  ('Corte Masculino', 'corte-masculino', 70, 10000, null::int, true, 12),
  ('Corte terapêutico com vela', 'corte-terapeutico-com-vela', 60, 28000, null::int, true, 13),
  ('Escova cabelo curto', 'escova-cabelo-curto', 60, 7000, null::int, true, 14),
  ('Escova modelada longa', 'escova-modelada-longa', 60, 11000, null::int, true, 15),
  ('Escova Simples Cabelo Médio', 'escova-simples-cabelo-medio', 60, 8000, null::int, true, 16),
  ('Escova Simples Longa', 'escova-simples-longa', 60, 9000, null::int, true, 17),
  ('Lazer terapia', 'lazer-terapia', 60, null::int, null::int, false, 18),
  ('Luzes', 'luzes', 120, 46000, null::int, true, 19),
  ('Maquiagem Social', 'maquiagem-social', 20, 18000, null::int, true, 20),
  ('Penteado e maquiagem', 'penteado-e-maquiagem', 120, 32000, null::int, true, 21),
  ('Penteado Social', 'penteado-social', 70, 18000, null::int, true, 22),
  ('Sessão de Lazer Terapia Masculina', 'sessao-de-lazer-terapia-masculina', 60, 26000, null::int, true, 23),
  ('Sessão de micro agulhamento', 'sessao-de-micro-agulhamento', 60, null::int, null::int, false, 24),
  ('Sessão de Terapia Capilar (Cabelo Curto Feminino)', 'sessao-de-terapia-capilar-cabelo-curto-feminino', 100, 25000, null::int, true, 25),
  ('Shampoo', 'shampoo', 60, null::int, null::int, false, 26),
  ('Sobrancelha Masculina', 'sobrancelha-masculina', 25, 3000, null::int, true, 27),
  ('Sobrancelha Feminina', 'sobrancelha-feminina', 25, 4000, null::int, true, 28),
  ('Terapia Capilar e Lead Terapia (novos atendimentos)', 'terapia-capilar-e-lead-terapia-novos-atendimentos', 120, 28000, null::int, true, 29),
  ('Tratamento Laser Terapia', 'tratamento-laser-terapia', 90, 30000, null::int, true, 30)
), base as (
  select coalesce(max(display_order), 0) as top from public.services
)
insert into public.services (name, slug, duration_minutes, price_cents, return_days, is_active, display_order)
select v.name, v.slug, v.minutes, v.price_cents, v.return_days, v.is_active, base.top + v.pos
from v cross join base
on conflict (slug) do update set
  duration_minutes = excluded.duration_minutes,
  price_cents      = excluded.price_cents,
  return_days      = excluded.return_days,
  is_active        = excluded.is_active;

-- 3. Produtos
create temp table tmp_catalog_products (
  name text, brand text, price_cents int, cost_cents int, stock int, min_stock int, is_active boolean
);
insert into tmp_catalog_products values
  ('Anti traspirante', null, 0, null, 0, null, false),
  ('Ativador Aonatural 500ml', 'Toctus', 12150, 8100, 1, 2, true),
  ('Balm Fitoativo Maria Bonita 500ml', 'Toctus', 14100, 9400, 1, 4, true),
  ('Balsamo Casa Herbert 500ml', 'Casa Herbert Cabeleireiros', 7000, 1500, 0, null, true),
  ('Condicionador Apotecário 220g', 'Toctus', 9550, 6350, 0, 3, true),
  ('Condicionador Bioativo Mãe Terra Toctus 250ml', 'Toctus', 8550, 5700, 1, 4, true),
  ('Condicionador Crescer Detox 250ml', 'Ornat', 8235, 3606, 6, 6, true),
  ('Condicionador hidratante com proteínas de aveia Ornat 250ml', 'Ornat', 5100, 2551, 2, 3, true),
  ('Condicionador Mix Naturals Ornat 250ml', 'Ornat', 8311, 3351, 6, 6, true),
  ('Condicionador Purificante Terrena', 'Toctus', 12960, 8640, 3, 6, true),
  ('Desodorante Rollon Ornat sem alumínio 70ml', 'Ornat', 2000, 1500, 0, null, true),
  ('Esfoliante Botânico Aonatural 500ml', 'Toctus', 14190, 9460, 1, 5, true),
  ('Finalizador Pró Resgate Multitratamento', 'Toctus', 14080, 8800, 0, 5, true),
  ('Fluido Bulbo Capilar Crescer Detox 60ml', 'Ornat', 8348, 4174, 2, 4, true),
  ('Fluido capilar Potencializador micro agulhamento 60ml gotas', 'Ornat', 15000, 4774, 1, 2, true),
  ('Fluido desembaraçante e condicionante Sofia 500ml', 'Ornat', 11898, 5100, 1, 2, true),
  ('Geléia Modeladora Pura', 'Toctus', 13035, 8690, 1, null, true),
  ('Leave-in 100ml Naturals', 'Ornat', 7113, 2540, 0, 4, true),
  ('Leave-in Naturals', null, 0, null, 0, null, false),
  ('Leave-in Ornat Naturals 250ml', 'Ornat', 7000, 3843, 0, 3, true),
  ('Manteiga Modeladora Pura 500g', 'Toctus', 12600, 8400, 0, 1, true),
  ('Máscara Botânico Aonatural 500ml', 'Toctus', 12975, 8650, 1, null, true),
  ('Máscara Chá Verde Mãe Terra 500g', 'Toctus', 14300, null, 0, null, true),
  ('Máscara em óleos Pura Toctus', 'Toctus', 13035, 8690, 0, 4, true),
  ('Máscara Fortificante Beauty Booster', 'Toctus', 13350, null, 0, null, true),
  ('Máscara Hidratação Serenice 175g Aromacqua Toctus', 'Toctus', 7485, 4940, 0, 2, true),
  ('Máscara Nutrição Plenitude 175g Aromacqua Toctus', 'Toctus', 8985, 4990, 1, 2, true),
  ('Máscara Pró Resgate Multitratamento 275g', 'Toctus', 14080, 8800, 0, null, true),
  ('Máscara Reconstrução Euphoria 175ml Aromacqua Toctus', 'Toctus', 8985, 5990, 1, 2, true),
  ('Máscara Reconstrutive Nano Carbon System Toctus 500g', 'Toctus', 19920, 12450, 1, 1, true),
  ('Máscara Smooth Clinic Liss', 'Toctus', 9700, null, 0, null, true),
  ('Modelador Botânico Aonatural 500ml', 'Toctus', 12975, 8650, 1, 4, true),
  ('Modelador de Cachos Pura 3A 3B 3C Toctus', 'Toctus', 12000, null, 0, null, true),
  ('Modelador de Cachos Pura 4A 4B 4C 500ml', 'Toctus', 12866, 8041, 1, 5, true),
  ('Multiprotetor Apotecário 300ml', 'Toctus', 11700, null, 0, 3, true),
  ('Óleo Elixir Apotecário 30ml', 'Toctus', 4950, null, 0, null, true),
  ('Pomada Beauty Booster 120g', 'Toctus', 11250, 7500, 1, 2, true),
  ('Reparador de Pontas Vivaz 30ml Aromacqua', 'Toctus', 6000, 3450, 4, 6, true),
  ('Reparador Nutritive Apotecário 30ml', 'Toctus', 6000, null, 0, null, true),
  ('Sérum Crescer Detox nanoativador antiqueda 30ml spray', 'Ornat', 11626, 4152, 4, 2, true),
  ('Sérum Pró Resgate Toctus', 'Toctus', 5800, null, 0, null, true),
  ('Sérum Pró Resgate 30ml', 'Toctus', 5000, null, 0, null, true),
  ('Shampoo Energizante Terrena', 'Toctus', 12960, 8640, 2, 6, true),
  ('Shampoo Maria Bonita', 'Toctus', 14100, 9400, 1, 4, true),
  ('Shampoo Apotecário 300ml Toctus', 'Toctus', 9525, 6350, 0, 3, true),
  ('Shampoo Beauty Booster Estimulante', 'Toctus', 13350, null, 0, null, true),
  ('Shampoo Bioativo Mãe Terra Toctus 250ml', 'Toctus', 9150, 5700, 1, 4, true),
  ('Shampoo Botânico Aonatural 500ml', 'Toctus', 12935, 8650, 1, null, true),
  ('Shampoo Casa Herbert Serenice 500ml', 'Casa Herbert Cabeleireiros', 7000, 1500, 0, null, true),
  ('Shampoo Crescer Detox 250ml', 'Ornat', 8235, 3628, 8, 10, true),
  ('Shampoo Equilíbrio Pura Toctus', 'Toctus', 13035, 8690, 1, 4, true),
  ('Shampoo Hidratante com proteínas da aveia Ornat', 'Ornat', 5100, 2663, 0, 3, true),
  ('Shampoo Melão com Gengibre Naturals Ornat 250ml', 'Ornat', 8311, 4031, 3, 6, true),
  ('Shampoo Mix Naturals Ornat 250ml', 'Ornat', 8133, 2922, 6, 6, true),
  ('Shampoo Pró Resgate Multitratamento 500ml', 'Toctus', 12480, 7800, 0, 5, true),
  ('Shampoo Reconstrutive Nano Carbon System Toctus', 'Toctus', 10350, null, 0, null, true),
  ('Shampoo refrescante gengibre mentolado 2 em 1 250ml', 'Ornat', 5464, 2732, 0, 4, true),
  ('Shampoo Reversor Ornat para cabelos grisalhos 250ml', 'Ornat', 8500, 4650, 1, 2, true),
  ('Shampoo Smooth Clinic Liss 500ml', 'Toctus', 9200, null, 0, null, true),
  ('Shampoo Tricológico Antiqueda e Ancoragem Toctus', 'Toctus', 19450, null, 0, null, true),
  ('Termoprotetor Apotecário', 'Toctus', 15000, null, 0, null, true),
  ('Tônico', null, 0, null, 0, null, false),
  ('Tônico Crescer Detox Nanoelixir Calmante 100ml', 'Ornat', 11000, 4043, 0, 3, true),
  ('Tônico Fator de Crescimento Aquadipharma', 'Toctus', 23821, null, 0, null, true),
  ('Tônico Fluido capilar 60ml', 'Ornat', 11000, 4638, 1, 3, true),
  ('Tônico Nanoativador antiqueda 30ml', 'Ornat', 9500, 4712, 1, 3, true),
  ('Tônico Restaurador Argiloterapia Terrena 100ml', 'Toctus', 12160, 7600, 1, 5, true),
  ('Tônico Restaurador Terrena', 'Toctus', 8400, 5600, 0, 6, true),
  ('Tônico Reversor Ornat para cabelos grisalhos 60ml', 'Ornat', 9000, 4650, 1, 2, true),
  ('Tônico Tricológico Antiqueda e Ancoragem Toctus', 'Toctus', 28386, null, 0, null, true);

update public.products p set
  price_cents = t.price_cents,
  cost_cents  = coalesce(t.cost_cents, p.cost_cents),
  min_stock   = t.min_stock,
  brand_id    = coalesce((select b.id from public.brands b where lower(btrim(b.name)) = lower(t.brand) limit 1), p.brand_id),
  is_active   = t.is_active
from tmp_catalog_products t
where lower(btrim(p.name)) = lower(t.name);

insert into public.products (name, price_cents, cost_cents, stock_quantity, min_stock, brand_id, is_active)
select t.name, t.price_cents, t.cost_cents, t.stock, t.min_stock,
       (select b.id from public.brands b where lower(btrim(b.name)) = lower(t.brand) limit 1),
       t.is_active
from tmp_catalog_products t
where not exists (select 1 from public.products p where lower(btrim(p.name)) = lower(t.name));

-- 4. Comissões por item (itens inativos sem comissão ficam de fora)
insert into public.commission_rules (professional_id, scope, ref_id, rate_bps)
select null, 'service', s.id, v.bps
from (values
  ('acertar-barba', 4000),
  ('aplicacao-de-terapia-capilar-1-sessao-cliente-que-ja-faz-tratamento', 4000),
  ('avaliacao-capilar', 3000),
  ('cabelo-curto-escova', 4000),
  ('color-terapia-grandha', 4000),
  ('coloracao-cabelo-curto', 4000),
  ('coloracao-cabelo-medio', 0),
  ('coloracao-feminino-super-longo', 3000),
  ('coloracao-masculina', 4000),
  ('corte-feminino', 4000),
  ('corte-masculino', 4000),
  ('corte-terapeutico-com-vela', 3000),
  ('escova-cabelo-curto', 4000),
  ('escova-modelada-longa', 3000),
  ('escova-simples-cabelo-medio', 0),
  ('escova-simples-longa', 0),
  ('luzes', 4000),
  ('maquiagem-social', 0),
  ('penteado-e-maquiagem', 4000),
  ('penteado-social', 0),
  ('sessao-de-lazer-terapia-masculina', 0),
  ('sessao-de-terapia-capilar-cabelo-curto-feminino', 0),
  ('sobrancelha-masculina', 0),
  ('sobrancelha-feminina', 0),
  ('terapia-capilar-e-lead-terapia-novos-atendimentos', 0),
  ('tratamento-laser-terapia', 0)
) as v(slug, bps)
join public.services s on s.slug = v.slug
where not exists (
  select 1 from public.commission_rules r
  where r.professional_id is null and r.scope = 'service' and r.ref_id = s.id
);

insert into public.commission_rules (professional_id, scope, ref_id, rate_bps)
select null, 'product', p.id, v.bps
from (values
  ('Ativador Aonatural 500ml', 1000),
  ('Balm Fitoativo Maria Bonita 500ml', 1000),
  ('Balsamo Casa Herbert 500ml', 1000),
  ('Condicionador Apotecário 220g', 1000),
  ('Condicionador Bioativo Mãe Terra Toctus 250ml', 1000),
  ('Condicionador Crescer Detox 250ml', 1000),
  ('Condicionador hidratante com proteínas de aveia Ornat 250ml', 1000),
  ('Condicionador Mix Naturals Ornat 250ml', 1000),
  ('Condicionador Purificante Terrena', 1000),
  ('Desodorante Rollon Ornat sem alumínio 70ml', 1000),
  ('Esfoliante Botânico Aonatural 500ml', 0),
  ('Finalizador Pró Resgate Multitratamento', 1000),
  ('Fluido Bulbo Capilar Crescer Detox 60ml', 1000),
  ('Fluido capilar Potencializador micro agulhamento 60ml gotas', 1000),
  ('Fluido desembaraçante e condicionante Sofia 500ml', 1000),
  ('Geléia Modeladora Pura', 1000),
  ('Leave-in 100ml Naturals', 1000),
  ('Leave-in Ornat Naturals 250ml', 1000),
  ('Manteiga Modeladora Pura 500g', 1000),
  ('Máscara Botânico Aonatural 500ml', 1000),
  ('Máscara Chá Verde Mãe Terra 500g', 0),
  ('Máscara em óleos Pura Toctus', 1000),
  ('Máscara Fortificante Beauty Booster', 0),
  ('Máscara Hidratação Serenice 175g Aromacqua Toctus', 1000),
  ('Máscara Nutrição Plenitude 175g Aromacqua Toctus', 1000),
  ('Máscara Pró Resgate Multitratamento 275g', 1000),
  ('Máscara Reconstrução Euphoria 175ml Aromacqua Toctus', 1000),
  ('Máscara Reconstrutive Nano Carbon System Toctus 500g', 1000),
  ('Máscara Smooth Clinic Liss', 0),
  ('Modelador Botânico Aonatural 500ml', 1000),
  ('Modelador de Cachos Pura 3A 3B 3C Toctus', 0),
  ('Modelador de Cachos Pura 4A 4B 4C 500ml', 1000),
  ('Multiprotetor Apotecário 300ml', 1000),
  ('Óleo Elixir Apotecário 30ml', 0),
  ('Pomada Beauty Booster 120g', 1000),
  ('Reparador de Pontas Vivaz 30ml Aromacqua', 1000),
  ('Reparador Nutritive Apotecário 30ml', 0),
  ('Sérum Crescer Detox nanoativador antiqueda 30ml spray', 1000),
  ('Sérum Pró Resgate Toctus', 0),
  ('Sérum Pró Resgate 30ml', 0),
  ('Shampoo Energizante Terrena', 1000),
  ('Shampoo Maria Bonita', 1000),
  ('Shampoo Apotecário 300ml Toctus', 1000),
  ('Shampoo Beauty Booster Estimulante', 0),
  ('Shampoo Bioativo Mãe Terra Toctus 250ml', 1000),
  ('Shampoo Botânico Aonatural 500ml', 1000),
  ('Shampoo Casa Herbert Serenice 500ml', 1000),
  ('Shampoo Crescer Detox 250ml', 1000),
  ('Shampoo Equilíbrio Pura Toctus', 1000),
  ('Shampoo Hidratante com proteínas da aveia Ornat', 1000),
  ('Shampoo Melão com Gengibre Naturals Ornat 250ml', 1000),
  ('Shampoo Mix Naturals Ornat 250ml', 1000),
  ('Shampoo Pró Resgate Multitratamento 500ml', 0),
  ('Shampoo Reconstrutive Nano Carbon System Toctus', 0),
  ('Shampoo refrescante gengibre mentolado 2 em 1 250ml', 1000),
  ('Shampoo Reversor Ornat para cabelos grisalhos 250ml', 1000),
  ('Shampoo Smooth Clinic Liss 500ml', 0),
  ('Shampoo Tricológico Antiqueda e Ancoragem Toctus', 0),
  ('Termoprotetor Apotecário', 0),
  ('Tônico Crescer Detox Nanoelixir Calmante 100ml', 1000),
  ('Tônico Fator de Crescimento Aquadipharma', 0),
  ('Tônico Fluido capilar 60ml', 1000),
  ('Tônico Nanoativador antiqueda 30ml', 1000),
  ('Tônico Restaurador Argiloterapia Terrena 100ml', 1000),
  ('Tônico Restaurador Terrena', 1000),
  ('Tônico Reversor Ornat para cabelos grisalhos 60ml', 1000),
  ('Tônico Tricológico Antiqueda e Ancoragem Toctus', 0)
) as v(name, bps)
join lateral (
  select id from public.products where lower(btrim(name)) = lower(v.name) order by created_at limit 1
) p on true
where not exists (
  select 1 from public.commission_rules r
  where r.professional_id is null and r.scope = 'product' and r.ref_id = p.id
);

-- 5. Pacotes
insert into public.service_packages (name, service_id, sessions, price_cents, valid_days)
select v.name, s.id, v.sessions, v.price_cents, null
from (values
  ('Pacote Master Terapia Capilar e Laser Terapia Masculina 6 sessões', 'terapia-capilar-e-lead-terapia-novos-atendimentos', 6, 138000),
  ('Pacote de escovas médios 4 sessões', 'escova-simples-cabelo-medio', 4, 26000),
  ('Pacote Ouro Terapia e Laser Terapia Capilar Feminina 6 sessões', 'terapia-capilar-e-lead-terapia-novos-atendimentos', 6, 150000),
  ('Pacote Prata Terapia e Laser Terapia Capilar Feminina 5 sessões', 'terapia-capilar-e-lead-terapia-novos-atendimentos', 5, 130000),
  ('Pacote Start Terapia Capilar e Laser Terapia Masculina 4 sessões', 'terapia-capilar-e-lead-terapia-novos-atendimentos', 4, 96000),
  ('Pacote Terapia Capilar e Fotobiomodulação Feminina 4 sessões', 'terapia-capilar-e-lead-terapia-novos-atendimentos', 4, 120000)
) as v(name, slug, sessions, price_cents)
join public.services s on s.slug = v.slug
where not exists (select 1 from public.service_packages sp where lower(btrim(sp.name)) = lower(v.name));

drop table tmp_catalog_products;
