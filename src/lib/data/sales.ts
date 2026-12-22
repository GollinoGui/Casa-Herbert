import type { AppointmentWithRelations, PaymentMethod, Sale, SaleItem, SalePayment, SaleStatus } from "@/types";
import { fetchAll, fetchByIds, getSupabase, unwrap } from "@/lib/supabase/server";
import { listAppointments } from "@/lib/data/appointments";

export type SaleLineInput =
  | { type: "service"; serviceId: string; unitPriceCents: number; quantity?: number }
  | { type: "product"; productId: string; quantity: number; unitPriceCents?: number }
  | { type: "custom"; description: string; unitPriceCents: number; quantity?: number };

export interface RegisterSaleInput {
  appointmentId?: string | null;
  customerId?: string | null;
  saleDate?: string | null;
  dueDate?: string | null;
  discountCents?: number;
  notes?: string | null;
  /** Quem vendeu (comissão). Ausente = o profissional do atendimento. */
  professionalId?: string | null;
  items: SaleLineInput[];
  /** Ausente = tudo fica em aberto (conta a receber). */
  payment?: {
    /** O que entra agora pela forma de pagamento (sem o saldo usado e sem o troco guardado). */
    amountCents: number;
    method: PaymentMethod;
    /** Só no crédito: 1 = à vista. Decide a taxa da maquininha (0030). */
    installments?: number | null;
    receiptTxid?: string | null;
    /** Saldo do cliente usado nesta venda (0026). */
    creditCents?: number;
    /** Troco que o cliente deixou como saldo; exige a venda paga por inteiro. */
    changeToCreditCents?: number;
  } | null;
  /** Contas em aberto do mesmo cliente quitadas junto (0035), na forma de `payment`. Valor = o que a tela mostrou que faltava. */
  openSales?: { saleIds: string[]; amountCents: number } | null;
  /** Comanda aberta que esta venda fecha (0037): apagada junto, na mesma transação. */
  draftId?: string | null;
  /** Venda lançada errada que esta substitui (0039): cancelada junto, na mesma transação. */
  correctsSaleId?: string | null;
}

export type SaleActionResult = { ok: true; saleId?: string } | { ok: false; error: string };

const SALE_SELECT = "*, sale_items(*), customer:customers(id, full_name, phone), customer_credits(amount_cents, kind)";

function toSale(r: Record<string, any>): Sale {
  const items: SaleItem[] = ((r.sale_items ?? []) as Record<string, any>[])
    // serviço primeiro, como a venda é montada
    .sort((a, b) => (a.item_type === b.item_type ? 0 : a.item_type === "service" ? -1 : 1))
    .map((i) => ({
      type: i.item_type,
      refId: i.ref_id,
      description: i.description,
      unitPriceCents: i.unit_price_cents,
      quantity: i.quantity,
      totalCents: i.total_cents,
    }));
  return {
    id: r.id,
    appointmentId: r.appointment_id,
    customerId: r.customer_id,
    professionalId: r.professional_id ?? null,
    customer: r.customer ? { id: r.customer.id, fullName: r.customer.full_name, phone: r.customer.phone } : null,
    items,
    discountCents: r.discount_cents ?? 0,
    totalCents: r.total_cents,
    paidCents: r.paid_cents ?? 0,
    creditCents: -((r.customer_credits ?? []) as { amount_cents: number; kind: string }[])
      .filter((c) => c.kind === "uso" || c.kind === "estorno")
      .reduce((sum, c) => sum + c.amount_cents, 0),
    status: r.status,
    paymentMethod: r.payment_method,
    notes: r.notes,
    saleDate: r.sale_date,
    dueDate: r.due_date,
    paidAt: r.paid_at,
    cancelledAt: r.cancelled_at,
    createdAt: r.created_at,
  };
}

type RpcResult = { ok: boolean; error?: string; saleId?: string };

function toResult(r: RpcResult, fallback: string): SaleActionResult {
  return r.ok ? { ok: true, saleId: r.saleId } : { ok: false, error: r.error ?? fallback };
}

/** Atômico no banco (register_sale em 0012): valida estoque de todas as linhas antes de baixar qualquer uma. */
export async function registerSale(input: RegisterSaleInput): Promise<SaleActionResult> {
  const { openSales, draftId, correctsSaleId, ...sale } = input;
  const result = unwrap(
    correctsSaleId
      ? await getSupabase().rpc("correct_sale", { p_sale_id: correctsSaleId, p: sale })
      : draftId
      ? await getSupabase().rpc("finish_sale_draft", {
          p_draft_id: draftId,
          p: sale,
          p_sale_ids: openSales?.saleIds ?? [],
          p_open_amount_cents: openSales?.amountCents ?? 0,
        })
      : openSales?.saleIds.length
      ? await getSupabase().rpc("register_sale_with_open", {
          p: sale,
          p_sale_ids: openSales.saleIds,
          p_open_amount_cents: openSales.amountCents,
        })
      : await getSupabase().rpc("register_sale", { p: sale })
  ) as RpcResult;
  return toResult(result, "Erro ao registrar a venda.");
}

export async function receiveSalePayment(input: {
  saleId: string;
  amountCents: number;
  method: PaymentMethod;
  date: string;
  receiptTxid?: string | null;
  installments?: number | null;
}): Promise<SaleActionResult> {
  const result = unwrap(
    await getSupabase().rpc("receive_sale_payment", {
      p_sale_id: input.saleId,
      p_amount_cents: input.amountCents,
      p_method: input.method,
      p_date: input.date,
      p_receipt_txid: input.receiptTxid ?? null,
      p_installments: input.method === "cartao_credito" ? input.installments ?? null : null,
    })
  ) as RpcResult;
  return toResult(result, "Erro ao registrar o recebimento.");
}

/** Um pagamento para várias vendas em aberto do mesmo cliente: quita da mais antiga para a mais nova (0035). */
export async function receiveSalesPayment(input: {
  saleIds: string[];
  amountCents: number;
  method: PaymentMethod;
  date: string;
  receiptTxid?: string | null;
  installments?: number | null;
}): Promise<SaleActionResult> {
  const result = unwrap(
    await getSupabase().rpc("receive_sales_payment", {
      p_sale_ids: input.saleIds,
      p_amount_cents: input.amountCents,
      p_method: input.method,
      p_date: input.date,
      p_receipt_txid: input.receiptTxid ?? null,
      p_installments: input.method === "cartao_credito" ? input.installments ?? null : null,
    })
  ) as RpcResult;
  return toResult(result, "Erro ao registrar o recebimento.");
}

export async function cancelSale(saleId: string, reason?: string): Promise<SaleActionResult> {
  const result = unwrap(
    await getSupabase().rpc("cancel_sale", { p_sale_id: saleId, p_reason: reason ?? null })
  ) as RpcResult;
  return toResult(result, "Erro ao cancelar a venda.");
}

export interface SaleFilters {
  dateFrom?: string;
  dateTo?: string;
  status?: SaleStatus[];
  customerId?: string;
  appointmentId?: string;
}

export async function listSales(filters: SaleFilters = {}): Promise<Sale[]> {
  const rows = await fetchAll<any>((from, to) => {
    let query = getSupabase().from("sales").select(SALE_SELECT);
    if (filters.dateFrom) query = query.gte("sale_date", filters.dateFrom);
    if (filters.dateTo) query = query.lte("sale_date", filters.dateTo);
    if (filters.status?.length) query = query.in("status", filters.status);
    if (filters.customerId) query = query.eq("customer_id", filters.customerId);
    if (filters.appointmentId) query = query.eq("appointment_id", filters.appointmentId);
    return query
      .order("sale_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to);
  });
  return rows.map(toSale);
}

/** Pagamentos do cliente por venda, do mais antigo ao mais novo, sem os estornados. */
export async function listCustomerPayments(customerId: string): Promise<SalePayment[]> {
  const rows = await fetchAll<Record<string, any>>((from, to) =>
    getSupabase()
      .from("cash_entries")
      .select("*")
      .eq("customer_id", customerId)
      .not("sale_id", "is", null)
      .order("entry_date", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );
  const reversed = new Set(rows.map((r) => r.reversal_of).filter(Boolean));
  return rows
    .filter((r) => r.direction === "in" && !r.reversal_of && !reversed.has(r.id))
    .map((r) => ({
      id: r.id,
      saleId: r.sale_id,
      date: r.entry_date,
      amountCents: r.amount_cents,
      method: r.payment_method,
      installments: r.installments ?? null,
    }));
}

/** Contas a receber: vendas em aberto, vencimento mais antigo primeiro. */
export async function listOpenSales(customerId?: string): Promise<Sale[]> {
  const rows = await fetchAll<any>((from, to) => {
    let query = getSupabase().from("sales").select(SALE_SELECT).eq("status", "open");
    if (customerId) query = query.eq("customer_id", customerId);
    return query.order("due_date", { ascending: true }).order("id").range(from, to);
  });
  return rows.map(toSale);
}

/**
 * Atendimentos concluídos no período que não têm venda ativa com serviço: sessões de pacote
 * (o dinheiro entrou na venda do pacote) e "Concluir sem venda". A tela de Serviços mostra os dois.
 */
export async function listCompletedWithoutServiceSale(dateFrom?: string, dateTo?: string): Promise<AppointmentWithRelations[]> {
  const done = await listAppointments({ status: ["COMPLETED"], dateFrom, dateTo });
  if (done.length === 0) return [];
  const rows = await fetchByIds<any>(done.map((a) => a.id), async (ids) =>
    unwrap(await getSupabase().from("sales").select(SALE_SELECT).in("appointment_id", ids))
  );
  const sales = rows.map(toSale);
  const charged = new Set(
    sales.filter((s) => s.status !== "cancelled" && s.items.some((i) => i.type === "service")).map((s) => s.appointmentId)
  );
  return done.filter((a) => !charged.has(a.id)).reverse();
}
