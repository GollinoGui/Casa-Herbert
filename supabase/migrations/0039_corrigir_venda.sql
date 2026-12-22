-- Casa Herbert — corrigir venda lançada errada.
--
-- Venda não é editada no lugar: o livro-caixa é só de inserção e estoque, comissão e saldo do
-- cliente saem da venda. Corrigir = cancelar a antiga (estorna o recebido, devolve estoque e
-- saldo usado) e registrar a certa, na mesma transação: se a nova for recusada (estoque,
-- comprovante, forma de pagamento), a antiga continua como estava.
-- Pacote fica de fora: as sessões nascem da venda (sell_package), não do register_sale.
create or replace function public.correct_sale(p_sale_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sale   public.sales%rowtype;
  v_result jsonb;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Venda não encontrada.');
  end if;
  if v_sale.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'Esta venda já foi cancelada. Feche esta tela e confira em Vendas.');
  end if;
  if exists (select 1 from public.customer_packages where sale_id = p_sale_id) then
    return jsonb_build_object('ok', false, 'error', 'Venda de pacote não dá para corrigir. Cancele e venda o pacote de novo.');
  end if;
  if nullif(p->>'appointmentId', '')::uuid is distinct from v_sale.appointment_id then
    return jsonb_build_object('ok', false, 'error', 'A venda corrigida precisa continuar ligada ao mesmo atendimento.');
  end if;

  begin
    v_result := public.cancel_sale(p_sale_id, 'corrigida');
    if coalesce((v_result->>'ok')::boolean, false) then
      v_result := public.register_sale(p);
    end if;
    if not coalesce((v_result->>'ok')::boolean, false) then
      raise exception using errcode = 'P0001', message = 'correct_sale_rollback';
    end if;
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'correct_sale_rollback' then
      raise;
    end if;
    -- Volta o cancelamento e devolve o motivo da recusa.
  end;

  return v_result;
end $$;

revoke execute on function public.correct_sale(uuid, jsonb) from public, anon, authenticated;
