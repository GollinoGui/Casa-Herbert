import type { Payable, PayableKind, PaymentMethod, RecurringBill } from "@/types";
import { todayDateStr } from "@/lib/utils/date-format";
import { getSupabase, unwrap } from "@/lib/supabase/server";
import type { PaymentSource } from "@/lib/finance/source";

function toPayable(r: Record<string, any>): Payable {
  return {
    id: r.id,
    description: r.description,
    category: r.category,
    supplier: r.supplier,
    amountCents: r.amount_cents,
    paidCents: r.paid_cents ?? 0,
    originalAmountCents: r.original_amount_cents ?? null,
    dueDate: r.due_date,
    status: r.status,
    paidOn: r.paid_on,
    paymentMethod: r.payment_method,
    recurringBillId: r.recurring_bill_id,
    purchaseId: r.purchase_id,
    notes: r.notes,
    kind: r.kind ?? (r.recurring_bill_id ? "fixa" : "variavel"),
    installmentNo: r.installment_no ?? null,
    installmentTotal: r.installment_total ?? null,
    createdAt: r.created_at,
  };
}

function toRecurringBill(r: Record<string, any>): RecurringBill {
  return {
    id: r.id,
    description: r.description,
    category: r.category,
    supplier: r.supplier,
    amountCents: r.amount_cents,
    dueDay: r.due_day,
    isActive: r.is_active,
    startsOn: r.starts_on,
  };
}

/** Garante que as contas fixas do mês existam (idempotente — pode rodar a cada abertura da tela). */
export async function generateRecurringPayables(month: string) {
  unwrap(await getSupabase().rpc("generate_recurring_payables", { p_month: month }));
}

/**
 * Contas fixas lançadas até o mês de `until`, para o Início e o sino não dependerem de alguém
 * abrir Contas a pagar. Se falhar, os avisos seguem com o que já existe.
 */
export async function ensureRecurringPayables(until: string) {
  const months = Array.from(new Set([todayDateStr(), until].map((d) => `${d.slice(0, 7)}-01`)));
  try {
    for (const month of months) await generateRecurringPayables(month);
  } catch (error) {
    console.error("[contas fixas]", error instanceof Error ? error.message : error);
  }
}

/**
 * Contas que vencem no mês (`month` = "YYYY-MM-01"). Com `overdueBefore`, junta as em aberto
 * vencidas antes do mês: elas aparecem no mês atual até alguém dar baixa.
 */
export async function listPayablesForMonth(month: string, options: { includeOverdue?: boolean } = {}): Promise<Payable[]> {
  const first = `${month.slice(0, 7)}-01`;
  const next = new Date(`${first}T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const nextFirst = next.toISOString().slice(0, 10);
  const inMonth = `and(due_date.gte.${first},due_date.lt.${nextFirst})`;
  const filter = options.includeOverdue ? `${inMonth},and(status.eq.open,due_date.lt.${first})` : inMonth;
  const rows = unwrap(await getSupabase().from("payables").select("*").or(filter).order("due_date", { ascending: true }));
  return rows.map(toPayable);
}

export interface PayableInput {
  description: string;
  category: string;
  supplier: string | null;
  amountCents: number;
  dueDate: string;
  notes: string | null;
  kind: PayableKind;
}

export interface NewPayableInput extends PayableInput {
  /** 1 = à vista. Parcelada: amountCents é o valor de cada parcela. */
  installments: number;
  paidNow: boolean;
  method: PaymentMethod | null;
  paidOn: string | null;
  fromReserve: boolean;
  /** Conferida na action contra a forma; o banco grava a origem deduzida da forma (trigger de 0029), que é a mesma. */
  source: PaymentSource | null;
}

/** Tudo numa RPC (create_payable, 0028): conta fixa + conta do mês, parcelas e a baixa, ou nada. */
export async function createPayableEntry(input: NewPayableInput): Promise<{ ok: boolean; error?: string }> {
  const result = await getSupabase().rpc("create_payable", { p: input });
  if (result.error?.code === "P0001") return { ok: false, error: result.error.message };
  return unwrap(result) as { ok: boolean; error?: string };
}

/** Só conta em aberto pode ser editada — a paga já está no livro-caixa. */
export async function updatePayable(id: string, input: PayableInput): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase();
  // Valor igual ao que já foi pago = conta quitada: em aberto ela ficaria faltando zero, sem como pagar nem cancelar.
  const current = unwrap(await supabase.from("payables").select("paid_cents").eq("id", id).maybeSingle());
  let settled: Record<string, unknown> = {};
  if (current && current.paid_cents > 0 && current.paid_cents === input.amountCents) {
    const entries = unwrap(
      await supabase.from("cash_entries").select("*").eq("payable_id", id).order("created_at", { ascending: false })
    );
    const reversed = new Set(entries.map((e) => e.reversal_of).filter(Boolean));
    const last = entries.find((e) => e.direction === "out" && !e.reversal_of && !reversed.has(e.id));
    settled = { status: "paid", paid_on: last?.entry_date ?? todayDateStr(), payment_method: last?.payment_method ?? null };
  }
  const result = await supabase
      .from("payables")
      .update({
        ...settled,
        description: input.description,
        category: input.category,
        supplier: input.supplier,
        amount_cents: input.amountCents,
        due_date: input.dueDate,
        notes: input.notes,
        kind: input.kind,
      })
      .eq("id", id)
      .eq("status", "open")
      .select("id")
      .maybeSingle();
  // chk_payables_paid_le_amount (0025): o valor não fica abaixo do que já foi pago.
  if (result.error?.code === "23514") return { ok: false, error: "O valor não pode ficar abaixo do que já foi pago desta conta." };
  return unwrap(result) ? { ok: true } : { ok: false, error: "Só contas em aberto podem ser editadas. Desfaça o pagamento antes." };
}

export async function cancelPayable(id: string): Promise<{ ok: boolean; error?: string }> {
  const row = unwrap(
    await getSupabase()
      .from("payables")
      .update({ status: "cancelled" })
      .eq("id", id)
      .eq("status", "open")
      .eq("paid_cents", 0)
      .select("id")
      .maybeSingle()
  );
  return row
    ? { ok: true }
    : { ok: false, error: "Só contas em aberto e sem pagamento podem ser canceladas. Desfaça os pagamentos antes." };
}

type RpcResult = { ok: boolean; error?: string };

/** settle = quitar (o total pago vira o valor final da conta); senão é pagamento parcial e ela segue em aberto. */
export async function payPayable(input: {
  id: string;
  amountCents: number;
  method: PaymentMethod;
  date: string;
  settle: boolean;
  fromReserve: boolean;
  source: PaymentSource;
}) {
  return unwrap(
    await getSupabase().rpc("pay_payable", {
      p_payable_id: input.id,
      p_amount_cents: input.amountCents,
      p_method: input.method,
      p_date: input.date,
      p_settle: input.settle,
      p_from_reserve: input.fromReserve,
      p_source: input.source,
    })
  ) as RpcResult;
}

export async function undoPayablePayment(id: string) {
  return unwrap(await getSupabase().rpc("undo_payable_payment", { p_payable_id: id })) as RpcResult;
}

export async function listRecurringBills(): Promise<RecurringBill[]> {
  const rows = unwrap(await getSupabase().from("recurring_bills").select("*").order("due_day"));
  return rows.map(toRecurringBill);
}

export interface RecurringBillInput {
  description: string;
  category: string;
  supplier: string | null;
  amountCents: number;
  dueDay: number;
  isActive: boolean;
}

function recurringRow(input: RecurringBillInput) {
  return {
    description: input.description,
    category: input.category,
    supplier: input.supplier,
    amount_cents: input.amountCents,
    due_day: input.dueDay,
    is_active: input.isActive,
  };
}

export async function saveRecurringBill(id: string | null, input: RecurringBillInput) {
  const supabase = getSupabase();
  if (id) unwrap(await supabase.from("recurring_bills").update(recurringRow(input)).eq("id", id));
  else unwrap(await supabase.from("recurring_bills").insert(recurringRow(input)));
}
