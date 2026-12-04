import type { CustomerCreditEntry, PaymentMethod } from "@/types";
import { getSupabase, unwrap } from "@/lib/supabase/server";

/** Saldo = soma de customer_credits (0026). Nada guardado em coluna. */
export async function getCustomerCreditBalance(customerId: string): Promise<number> {
  const rows = unwrap(await getSupabase().from("customer_credits").select("amount_cents").eq("customer_id", customerId));
  return rows.reduce((sum: number, r: { amount_cents: number }) => sum + r.amount_cents, 0);
}

export async function listCustomerCredits(customerId: string): Promise<CustomerCreditEntry[]> {
  const rows = unwrap(
    await getSupabase().from("customer_credits").select("*").eq("customer_id", customerId).order("created_at", { ascending: false })
  );
  return rows.map((r: Record<string, any>) => ({
    id: r.id,
    amountCents: r.amount_cents,
    kind: r.kind,
    saleId: r.sale_id,
    description: r.description,
    createdAt: r.created_at,
  }));
}

export interface AdjustCustomerCreditInput {
  customerId: string;
  /** in = cliente deixou dinheiro como saldo; out = saldo devolvido a ele. */
  direction: "in" | "out";
  amountCents: number;
  method: PaymentMethod;
  date?: string | null;
  notes?: string | null;
}

export async function adjustCustomerCredit(input: AdjustCustomerCreditInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = unwrap(await getSupabase().rpc("adjust_customer_credit", { p: input })) as { ok: boolean; error?: string };
  return result.ok ? { ok: true } : { ok: false, error: result.error ?? "Erro ao lançar o saldo." };
}
