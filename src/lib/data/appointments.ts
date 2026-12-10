import { matchesSearch } from "@/lib/utils/search";
import type { AppointmentStatus, AppointmentWithRelations } from "@/types";
import { fetchAll, getSupabase, unwrap } from "@/lib/supabase/server";
import { APPOINTMENT_WITH_RELATIONS, toAppointmentWithRelations } from "@/lib/supabase/mappers";
import { addDaysToDateStr, nowTimeStr, todayDateStr } from "@/lib/utils/date-format";
import { attachPackageSessions } from "@/lib/data/package-sessions";

const ACTIVE_STATUSES: AppointmentStatus[] = ["PENDING", "CONFIRMED"];

function byDateTime(a: AppointmentWithRelations, b: AppointmentWithRelations) {
  return (a.date + a.startTime).localeCompare(b.date + b.startTime);
}

export interface AppointmentFilters {
  status?: AppointmentStatus[];
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}

export async function listAppointments(filters: AppointmentFilters = {}): Promise<AppointmentWithRelations[]> {
  const rows = await fetchAll<any>((from, to) => {
    let query = getSupabase().from("appointments").select(APPOINTMENT_WITH_RELATIONS);
    if (filters.status?.length) query = query.in("status", filters.status);
    if (filters.dateFrom) query = query.gte("appointment_date", filters.dateFrom);
    if (filters.dateTo) query = query.lte("appointment_date", filters.dateTo);
    return query.order("appointment_date").order("id").range(from, to);
  });
  const items = rows.map(toAppointmentWithRelations);

  const search = filters.search?.trim();
  const filtered = search
    ? items.filter((a) => matchesSearch(search, a.customer.fullName, a.service.name) || a.customer.phone.includes(search))
    : items;

  return attachPackageSessions(filtered.sort(byDateTime));
}

export async function getAppointmentById(id: string): Promise<AppointmentWithRelations | null> {
  const row = unwrap(
    await getSupabase().from("appointments").select(APPOINTMENT_WITH_RELATIONS).eq("id", id).maybeSingle()
  );
  if (!row) return null;
  const [appointment] = await attachPackageSessions([toAppointmentWithRelations(row)]);
  return appointment;
}

/**
 * Atualiza só se o status atual estiver em `fromStatuses` — null se não existir ou não puder transicionar.
 * `onlyStandalone`: sessão de pacote não passa por aqui (desmarcar pede a decisão do pacote e
 * concluir não aceita data futura — ver cancel_package_session/use_package_session em 0018).
 */
async function transition(
  id: string,
  fromStatuses: AppointmentStatus[],
  changes: Record<string, unknown>,
  onlyStandalone = false,
  untilDate?: string
): Promise<AppointmentWithRelations | null> {
  let query = getSupabase().from("appointments").update(changes).eq("id", id).in("status", fromStatuses);
  if (onlyStandalone) query = query.is("customer_package_id", null);
  if (untilDate) query = query.lte("appointment_date", untilDate);
  const row = unwrap(await query.select(APPOINTMENT_WITH_RELATIONS).maybeSingle());
  return row ? toAppointmentWithRelations(row) : null;
}

export async function confirmAppointment(id: string): Promise<AppointmentWithRelations | null> {
  return transition(id, ["PENDING"], { status: "CONFIRMED", confirmed_at: new Date().toISOString() });
}

/** O motivo entra depois da observação interna que já existia (ex.: alergia), nunca no lugar dela. */
async function notesWithReason(id: string, label: string, reason?: string): Promise<{ admin_notes?: string }> {
  if (!reason) return {};
  const row = unwrap(await getSupabase().from("appointments").select("admin_notes").eq("id", id).maybeSingle());
  return { admin_notes: [row?.admin_notes, `${label}: ${reason}`].filter(Boolean).join("\n") };
}

export async function rejectAppointment(id: string, reason?: string): Promise<AppointmentWithRelations | null> {
  return transition(id, ["PENDING"], {
    status: "REJECTED",
    cancelled_at: new Date().toISOString(),
    ...(await notesWithReason(id, "Motivo da recusa", reason)),
  }, true);
}

export async function cancelAppointment(id: string, reason?: string): Promise<AppointmentWithRelations | null> {
  return transition(id, ACTIVE_STATUSES, {
    status: "CANCELLED",
    cancelled_at: new Date().toISOString(),
    ...(await notesWithReason(id, "Motivo do cancelamento", reason)),
  }, true);
}

/** Só no dia do atendimento ou depois: concluir baixa a receita do estoque (trigger de 0016). Mesma regra do register_sale (0025). */
export async function completeAppointment(id: string): Promise<AppointmentWithRelations | null> {
  return transition(id, ["CONFIRMED"], { status: "COMPLETED" }, true, todayDateStr());
}

async function updateFields(id: string, changes: Record<string, unknown>): Promise<AppointmentWithRelations | null> {
  const row = unwrap(
    await getSupabase()
      .from("appointments")
      .update(changes)
      .eq("id", id)
      .select(APPOINTMENT_WITH_RELATIONS)
      .maybeSingle()
  );
  return row ? toAppointmentWithRelations(row) : null;
}

export async function updateAppointmentAdminNotes(id: string, notes: string): Promise<AppointmentWithRelations | null> {
  return updateFields(id, { admin_notes: notes });
}

export async function updateAppointmentPrice(
  id: string,
  priceCents: number | null
): Promise<AppointmentWithRelations | null> {
  return updateFields(id, { price_cents: priceCents });
}

export async function getDashboardStats() {
  const today = todayDateStr();
  const in7 = addDaysToDateStr(today, 7);
  const in30 = addDaysToDateStr(today, 30);

  const [upcomingRows, pendingCount, confirmedCount] = await Promise.all([
    getSupabase()
      .from("appointments")
      .select(APPOINTMENT_WITH_RELATIONS)
      .gte("appointment_date", today)
      .lte("appointment_date", in30)
      .not("status", "in", "(CANCELLED,REJECTED)"),
    getSupabase().from("appointments").select("id", { count: "exact", head: true }).eq("status", "PENDING"),
    getSupabase().from("appointments").select("id", { count: "exact", head: true }).eq("status", "CONFIRMED"),
  ]);

  const nextMonth = await attachPackageSessions(unwrap(upcomingRows).map(toAppointmentWithRelations).sort(byDateTime));
  const todayAppointments = nextMonth.filter((a) => a.date === today);

  return {
    todayCount: todayAppointments.length,
    pendingCount: pendingCount.count ?? 0,
    confirmedCount: confirmedCount.count ?? 0,
    weekCount: nextMonth.filter((a) => a.date <= in7).length,
    monthCount: nextMonth.length,
    upcoming: nextMonth.filter((a) => ACTIVE_STATUSES.includes(a.status)).slice(0, 6),
    todayAppointments,
  };
}

export async function updateAppointmentDiscount(
  id: string,
  discountCents: number
): Promise<AppointmentWithRelations | null> {
  return updateFields(id, { discount_cents: Math.max(0, Math.round(discountCents)) });
}

/**
 * Valor dos atendimentos ainda marcados (pendentes e confirmados) de hoje até o fim
 * do mês: o valor combinado no agendamento, ou o preço do serviço, menos o desconto.
 * Sessão de pacote fica de fora: o dinheiro já entrou na venda do pacote.
 * É previsão: "sob consulta" pode não virar entrada no caixa.
 */
export async function getMonthScheduledCents(): Promise<number> {
  const today = todayDateStr();
  const monthEnd = addDaysToDateStr(`${addDaysToDateStr(`${today.slice(0, 7)}-01`, 32).slice(0, 7)}-01`, -1);
  const rows = unwrap(
    await getSupabase()
      .from("appointments")
      .select("price_cents, discount_cents, service:services(price_cents)")
      .in("status", ACTIVE_STATUSES)
      .is("customer_package_id", null)
      .gte("appointment_date", today)
      .lte("appointment_date", monthEnd)
  );
  return rows.reduce((sum, r: any) => sum + Math.max(0, (r.price_cents ?? r.service?.price_cents ?? 0) - (r.discount_cents ?? 0)), 0);
}

/** Quanto tempo para trás o aviso de atendimento não concluído olha: mais antigo que isso já virou ruído. */
const UNFINISHED_LOOKBACK_DAYS = 30;

/**
 * Atendimentos confirmados que já terminaram e ninguém concluiu: venda, sessão de pacote ou
 * falta que não foram lançadas. Do mais antigo para o mais novo.
 */
export async function getUnfinishedAppointments(): Promise<AppointmentWithRelations[]> {
  const today = todayDateStr();
  const now = nowTimeStr();
  const rows = unwrap(
    await getSupabase()
      .from("appointments")
      .select(APPOINTMENT_WITH_RELATIONS)
      .eq("status", "CONFIRMED")
      .gte("appointment_date", addDaysToDateStr(today, -UNFINISHED_LOOKBACK_DAYS))
      .lte("appointment_date", today)
  );
  const list = rows
    .map(toAppointmentWithRelations)
    .filter((a) => a.date < today || a.endTime <= now)
    .sort(byDateTime);
  return attachPackageSessions(list);
}
