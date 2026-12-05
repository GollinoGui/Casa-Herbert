import type { CashClosing, CashDrawerPreview, CashOpening } from "@/types";
import { fetchAll, getSupabase, unwrap } from "@/lib/supabase/server";
import { buildCashSessions, type DrawerEntry } from "@/lib/finance/cash-sessions";
import { salonDateOf, todayDateStr } from "@/lib/utils/date-format";

type Row = Record<string, any>;

function toCashClosing(r: Row): CashClosing {
  return {
    id: r.id,
    closingDate: r.closing_date,
    openingCents: r.opening_cents,
    cashInCents: r.cash_in_cents,
    cashOutCents: r.cash_out_cents,
    expectedCents: r.expected_cents,
    countedCents: r.counted_cents,
    withdrawnCents: r.withdrawn_cents,
    differenceCents: r.difference_cents,
    posted: r.adjustment_entry_id != null,
    notes: r.notes ?? null,
    createdAt: r.created_at,
  };
}

function toCashOpening(r: Row): CashOpening {
  return {
    id: r.id,
    openingDate: r.opening_date,
    expectedCents: r.expected_cents ?? null,
    countedCents: r.counted_cents,
    differenceCents: r.difference_cents ?? null,
    posted: r.adjustment_entry_id != null,
    notes: r.notes ?? null,
    automatic: r.automatic === true,
    createdAt: r.created_at,
  };
}

/** O que a gaveta deveria ter agora (cash_drawer_preview, 0017/0023). */
export async function getCashDrawerPreview(openingCents = 0): Promise<CashDrawerPreview> {
  return unwrap(await getSupabase().rpc("cash_drawer_preview", { p_opening_cents: openingCents })) as CashDrawerPreview;
}

export async function listCashClosings(limit = 30): Promise<CashClosing[]> {
  const rows = unwrap(
    await getSupabase().from("cash_closings").select("*").order("created_at", { ascending: false }).limit(limit)
  );
  return rows.map(toCashClosing);
}

export async function listCashOpenings(limit = 30): Promise<CashOpening[]> {
  const rows = unwrap(
    await getSupabase().from("cash_openings").select("*").order("created_at", { ascending: false }).limit(limit)
  );
  return rows.map(toCashOpening);
}

/** Meia-noite (fuso do salão) do dia, como ISO. */
function salonDayStartIso(date: string) {
  return new Date(`${date}T00:00:00-03:00`).toISOString();
}

/**
 * Tudo que a tela do caixa mostra: o caixa atual com os lançamentos (todas as formas, sem as
 * taxas da maquininha, que não passam pela gaveta) e os últimos `shown` caixas fechados.
 */
export async function getCashDrawerScreen(shown = 30) {
  const [preview, closings, openings] = await Promise.all([
    getCashDrawerPreview(),
    listCashClosings(shown + 1),
    listCashOpenings(shown + 1),
  ]);
  const extra = closings.length > shown ? closings[closings.length - 1] : null;
  const oldest = [...closings, ...openings].map((x) => x.createdAt).sort()[0];
  const from = extra ? extra.createdAt : salonDayStartIso(oldest ? salonDateOf(oldest) : todayDateStr());

  const supabase = getSupabase();
  const rows = await fetchAll<Record<string, any>>((a, b) =>
    supabase
      .from("cash_entries")
      .select("id, created_at, direction, amount_cents, category, description, payment_method, fee_of, customer:customers(full_name)")
      .gte("created_at", from)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(a, b)
  );
  const entries: DrawerEntry[] = rows
    .filter((r) => r.fee_of == null)
    .map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      direction: r.direction,
      amountCents: r.amount_cents,
      category: r.category,
      description: r.description,
      paymentMethod: r.payment_method,
      customerName: r.customer?.full_name ?? null,
    }));

  const sessions = buildCashSessions(closings, openings, entries, shown);
  return { preview, ...sessions };
}

export interface OpenCashDrawerInput {
  countedCents: number;
  postDifference: boolean;
  notes?: string;
}

/** Abre o caixa (open_cash_drawer, 0023). Recusa se já houver abertura depois do último fechamento. */
export async function openCashDrawer(
  input: OpenCashDrawerInput
): Promise<{ ok: true; differenceCents: number } | { ok: false; error: string }> {
  const result = unwrap(await getSupabase().rpc("open_cash_drawer", { p: input })) as {
    ok: boolean;
    error?: string;
    differenceCents?: number;
  };
  return result.ok
    ? { ok: true, differenceCents: result.differenceCents ?? 0 }
    : { ok: false, error: result.error ?? "Não foi possível abrir o caixa." };
}

export interface CloseCashDrawerInput {
  countedCents: number;
  withdrawnCents: number;
  openingCents?: number;
  postDifference: boolean;
  notes?: string;
}

export async function closeCashDrawer(
  input: CloseCashDrawerInput
): Promise<{ ok: true; differenceCents: number } | { ok: false; error: string }> {
  const result = unwrap(await getSupabase().rpc("close_cash_drawer", { p: input })) as {
    ok: boolean;
    error?: string;
    differenceCents?: number;
  };
  return result.ok
    ? { ok: true, differenceCents: result.differenceCents ?? 0 }
    : { ok: false, error: result.error ?? "Não foi possível fechar o caixa." };
}
