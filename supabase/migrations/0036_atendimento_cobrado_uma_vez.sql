-- Casa Herbert — o serviço de um atendimento é cobrado uma vez só.
--
-- Com o painel aberto em dois aparelhos, o segundo "Finalizar" passava: o register_sale_core
-- aceita atendimento já COMPLETED (para vender produto depois), e cobrava o serviço de novo.
-- Venda só de produto continua liberada, e cancelar a venda anterior libera a cobrança.
--
-- Igual à de 0030, mais essa conferência. O `for update` faz o segundo aparelho esperar o primeiro.
create or replace function public.register_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_n       int := nullif(p->'payment'->>'installments', '')::int;
  v_method  text := nullif(p->'payment'->>'method', '');
  v_appt_id uuid := nullif(p->>'appointmentId', '')::uuid;
  v_result  jsonb;
begin
  if v_n is not null and (v_n < 1 or v_n > 24) then
    return jsonb_build_object('ok', false, 'error', 'Número de parcelas inválido.');
  end if;
  if v_n is not null and v_n > 1 and v_method is distinct from 'cartao_credito' then
    return jsonb_build_object('ok', false, 'error', 'Só o cartão de crédito é parcelado.');
  end if;

  if v_appt_id is not null
     and exists (select 1 from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) i
                 where i->>'type' is distinct from 'product') then
    perform 1 from public.appointments where id = v_appt_id for update;
    if exists (select 1 from public.sales s
               join public.sale_items si on si.sale_id = s.id
               where s.appointment_id = v_appt_id and s.status <> 'cancelled' and si.item_type = 'service') then
      return jsonb_build_object('ok', false, 'error', 'Este atendimento já foi cobrado. Para lançar de novo, cancele a venda anterior.');
    end if;
  end if;

  perform set_config('casa.parcelas', coalesce(v_n::text, ''), true);
  v_result := public.register_sale_credit(p);
  perform set_config('casa.parcelas', '', true);
  return v_result;
end $$;

revoke execute on function public.register_sale(jsonb) from public, anon, authenticated;

-- Contas que ficaram em aberto depois de editadas para o valor já pago: estão quitadas.
update public.payables p
set status = 'paid',
    paid_on = coalesce(e.entry_date, (now() at time zone 'America/Sao_Paulo')::date),
    payment_method = e.payment_method
from public.payables o
left join lateral (
  select c.entry_date, c.payment_method
  from public.cash_entries c
  where c.payable_id = o.id and c.direction = 'out' and c.reversal_of is null
    and not exists (select 1 from public.cash_entries r where r.reversal_of = c.id)
  order by c.created_at desc
  limit 1
) e on true
where p.id = o.id and o.status = 'open' and o.paid_cents > 0 and o.paid_cents = o.amount_cents;
