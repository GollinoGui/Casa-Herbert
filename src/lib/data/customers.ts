import type { AppointmentWithRelations, Customer } from "@/types";
import { canonicalPhone } from "@/lib/utils/phone";
import { addDaysToDateStr, diffInCalendarDays, todayDateStr } from "@/lib/utils/date-format";
import { fetchAll, getSupabase, PG_FOREIGN_KEY_VIOLATION, PG_UNIQUE_VIOLATION, unwrap } from "@/lib/supabase/server";
import { APPOINTMENT_WITH_RELATIONS, toAppointmentWithRelations, toCustomer } from "@/lib/supabase/mappers";

/** Só os ativos, salvo `includeArchived` (a tela de Clientes, que tem a aba de arquivados). */
export async function getCustomers({ includeArchived = false } = {}): Promise<Customer[]> {
  const rows = await fetchAll<any>((from, to) => {
    let query = getSupabase().from("customers").select("*");
    if (!includeArchived) query = query.is("archived_at", null);
    return query.order("id").range(from, to);
  });
  return rows.map(toCustomer).sort((a, b) => a.fullName.localeCompare(b.fullName, "pt-BR"));
}

async function getArchivedCustomerIds(): Promise<Set<string>> {
  const rows = await fetchAll<{ id: string }>((from, to) =>
    getSupabase().from("customers").select("id").not("archived_at", "is", null).order("id").range(from, to)
  );
  return new Set(rows.map((r) => r.id));
}

export async function getCustomerById(id: string): Promise<Customer | null> {
  const row = unwrap(await getSupabase().from("customers").select("*").eq("id", id).maybeSingle());
  return row ? toCustomer(row) : null;
}

/**
 * O cliente é reconhecido pelo telefone canônico (com ou sem 55, com ou sem máscara).
 * Devolve a titular do número: parente cadastrada no mesmo celular (phone_owner_id) não entra.
 */
export async function findCustomerByPhone(phone: string): Promise<Customer | null> {
  const row = unwrap(
    await getSupabase()
      .from("customers")
      .select("*")
      .eq("normalized_phone", canonicalPhone(phone))
      .is("phone_owner_id", null)
      .maybeSingle()
  );
  return row ? toCustomer(row) : null;
}

export async function getCustomerAppointments(customerId: string): Promise<AppointmentWithRelations[]> {
  const rows = unwrap(
    await getSupabase()
      .from("appointments")
      .select(APPOINTMENT_WITH_RELATIONS)
      .eq("customer_id", customerId)
      .order("appointment_date", { ascending: false })
      .order("start_time", { ascending: false })
  );
  return rows.map(toAppointmentWithRelations);
}

export interface FindOrCreateCustomerInput {
  fullName: string;
  phone: string;
  email?: string | null;
}

/**
 * Deduplica pelo telefone canônico — não representa login, só liga o pedido à ficha
 * que já existe. Um cliente já cadastrado mantém o nome da ficha: quem digita um
 * telefone no site não pode renomear o cadastro feito no painel. O e-mail só é
 * preenchido se a ficha ainda não tiver um.
 */
export async function findOrCreateCustomer(input: FindOrCreateCustomerInput): Promise<Customer> {
  const supabase = getSupabase();

  const existing = await findCustomerByPhone(input.phone);
  if (existing) {
    // Cliente arquivado que volta a pedir horário volta para a lista.
    const patch: Record<string, unknown> = {};
    if (input.email && !existing.email) patch.email = input.email;
    if (existing.archivedAt) patch.archived_at = null;
    if (Object.keys(patch).length) {
      const row = unwrap(await supabase.from("customers").update(patch).eq("id", existing.id).select("*").single());
      return toCustomer(row);
    }
    return existing;
  }

  const inserted = await supabase
    .from("customers")
    .insert({ full_name: input.fullName, phone: input.phone, email: input.email || null })
    .select("*")
    .single();
  // Corrida: outra requisição criou o mesmo telefone entre o select e o insert.
  if (inserted.error?.code === PG_UNIQUE_VIOLATION) return findOrCreateCustomer(input);
  return toCustomer(unwrap(inserted));
}

export interface CustomerInput {
  fullName: string;
  phone: string;
  email: string | null;
  birthDate?: string | null;
  /** Quem cadastra confirmou que é parente da titular do número e vai usar o mesmo celular. */
  sharePhone?: boolean;
}

function customerRow(input: CustomerInput, phoneOwnerId: string | null) {
  const row: Record<string, unknown> = {
    full_name: input.fullName,
    phone: input.phone,
    email: input.email || null,
    phone_owner_id: phoneOwnerId,
  };
  if (input.birthDate !== undefined) row.birth_date = input.birthDate || null;
  return row;
}

export type SaveCustomerResult =
  | { ok: true; customer: Customer }
  /** `phoneOwner`: o celular é de outra ficha; a tela pergunta se é parente e reenvia com `sharePhone`. */
  | { ok: false; error: string; phoneOwner?: { id: string; fullName: string } };

function phoneTaken(owner: Customer): SaveCustomerResult {
  return {
    ok: false,
    error: `Esse celular já está cadastrado para ${owner.fullName}${owner.archivedAt ? " (nos arquivados)" : ""}.`,
    phoneOwner: { id: owner.id, fullName: owner.fullName },
  };
}

/**
 * Celular de outra ficha só vira "parente no mesmo celular" com a confirmação
 * (`sharePhone`); quem já é parente daquela titular continua sem precisar confirmar.
 */
async function resolvePhoneOwner(id: string | null, input: CustomerInput): Promise<{ ownerId: string | null } | { taken: Customer }> {
  const owner = await findCustomerByPhone(input.phone);
  if (!owner || owner.id === id) return { ownerId: null };
  if (input.sharePhone) return { ownerId: owner.id };
  if (id && (await getCustomerById(id))?.phoneOwnerId === owner.id) return { ownerId: owner.id };
  return { taken: owner };
}

async function saveResult(
  result: { data: Record<string, unknown> | null; error: { code?: string; message: string } | null },
  phone: string
): Promise<SaveCustomerResult> {
  // Corrida: outra ficha pegou o número entre a conferência e a gravação.
  if (result.error?.code === PG_UNIQUE_VIOLATION) {
    const owner = await findCustomerByPhone(phone);
    return owner ? phoneTaken(owner) : { ok: false, error: "Esse celular já está cadastrado para outro cliente." };
  }
  if (result.error?.message.includes("PHONE_OWNER_HAS_RELATIVES")) {
    return { ok: false, error: "Outras fichas (parentes) usam o celular desta, então ela não pode passar a usar o celular de outra pessoa." };
  }
  if (result.error?.message.includes("PHONE_OWNER_")) {
    return { ok: false, error: "O celular da outra ficha acabou de mudar. Confira o número e salve de novo." };
  }
  const row = unwrap(result);
  if (!row) return { ok: false, error: "Cliente não encontrado." };
  return { ok: true, customer: toCustomer(row) };
}

export async function createCustomer(input: CustomerInput): Promise<SaveCustomerResult> {
  const phone = await resolvePhoneOwner(null, input);
  if ("taken" in phone) return phoneTaken(phone.taken);
  const result = await getSupabase().from("customers").insert(customerRow(input, phone.ownerId)).select("*").single();
  return saveResult(result, input.phone);
}

export async function updateCustomer(id: string, input: CustomerInput): Promise<SaveCustomerResult> {
  const phone = await resolvePhoneOwner(id, input);
  if ("taken" in phone) return phoneTaken(phone.taken);
  const result = await getSupabase()
    .from("customers")
    .update(customerRow(input, phone.ownerId))
    .eq("id", id)
    .select("*")
    .maybeSingle();
  return saveResult(result, input.phone);
}

function isLeapYear(year: number) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export interface UpcomingBirthday {
  customer: Customer;
  /** Dia do aniversário neste ciclo ("YYYY-MM-DD"). */
  date: string;
  /** 0 = hoje. */
  daysAway: number;
}

/**
 * Aniversários de hoje até `days - 1` dias à frente. Compara dia e mês (o ano
 * do cadastro não importa), então atravessa a virada do ano. Quem nasceu em
 * 29/02 comemora em 28/02 nos anos não bissextos.
 */
export async function getUpcomingBirthdays(days = 7): Promise<UpcomingBirthday[]> {
  const today = todayDateStr();
  const rows = unwrap(
    await getSupabase().from("customers").select("*").not("birth_date", "is", null).is("archived_at", null)
  );
  const window = new Map<string, { date: string; daysAway: number }>();
  for (let i = 0; i < days; i++) {
    const date = addDaysToDateStr(today, i);
    window.set(date.slice(5), { date, daysAway: i });
    if (date.slice(5) === "02-28" && !isLeapYear(Number(date.slice(0, 4)))) window.set("02-29", { date, daysAway: i });
  }
  return rows
    .map(toCustomer)
    .flatMap((customer) => {
      const hit = customer.birthDate ? window.get(customer.birthDate.slice(5)) : undefined;
      return hit ? [{ customer, ...hit }] : [];
    })
    .sort((a, b) => a.daysAway - b.daysAway || a.customer.fullName.localeCompare(b.customer.fullName, "pt-BR"));
}

export interface LapsedCustomer {
  customer: Customer;
  /** Último atendimento concluído. */
  lastVisit: string;
  daysSince: number;
}

/**
 * Quem já foi atendido no último ano, não tem atendimento concluído há pelo
 * menos `lapsedDays` dias e não tem nada marcado. Quem nunca foi atendido não
 * entra: não é "sumido", é só cadastro. Volta os mais recentes primeiro (os
 * mais fáceis de trazer de volta) e o total.
 */
export async function getLapsedCustomers(lapsedDays: number, limit = 8): Promise<{ total: number; list: LapsedCustomer[] }> {
  const supabase = getSupabase();
  const today = todayDateStr();
  const [completed, upcoming, archived] = await Promise.all([
    fetchAll<{ id: string; customer_id: string; appointment_date: string }>((from, to) =>
      supabase
        .from("appointments")
        .select("id, customer_id, appointment_date")
        .eq("status", "COMPLETED")
        .gte("appointment_date", addDaysToDateStr(today, -365))
        .lte("appointment_date", today)
        .order("id")
        .range(from, to)
    ),
    fetchAll<{ id: string; customer_id: string }>((from, to) =>
      supabase
        .from("appointments")
        .select("id, customer_id")
        .in("status", ["PENDING", "CONFIRMED"])
        .gte("appointment_date", today)
        .order("id")
        .range(from, to)
    ),
    getArchivedCustomerIds(),
  ]);

  const lastVisit = new Map<string, string>();
  for (const a of completed) {
    const prev = lastVisit.get(a.customer_id);
    if (!prev || a.appointment_date > prev) lastVisit.set(a.customer_id, a.appointment_date);
  }
  const booked = new Set(upcoming.map((a) => a.customer_id));
  const cutoff = addDaysToDateStr(today, -lapsedDays);
  const lapsed = [...lastVisit]
    .filter(([id, date]) => date <= cutoff && !booked.has(id) && !archived.has(id))
    .sort((a, b) => b[1].localeCompare(a[1]));
  if (!lapsed.length) return { total: 0, list: [] };

  const top = lapsed.slice(0, limit);
  const rows = unwrap(await supabase.from("customers").select("*").in("id", top.map(([id]) => id)));
  const byId = new Map(rows.map((r) => [r.id as string, toCustomer(r)]));
  const list = top.flatMap(([id, date]) => {
    const customer = byId.get(id);
    return customer ? [{ customer, lastVisit: date, daysSince: diffInCalendarDays(today, date) }] : [];
  });
  return { total: lapsed.length, list };
}

export async function updateCustomerNotes(id: string, notes: string): Promise<Customer | null> {
  const row = unwrap(
    await getSupabase().from("customers").update({ notes }).eq("id", id).select("*").maybeSingle()
  );
  return row ? toCustomer(row) : null;
}

export interface ReturnDueCustomer {
  customer: Customer;
  serviceName: string;
  lastVisit: string;
  /** Dia sugerido para o retorno (último atendimento + prazo do serviço). */
  dueDate: string;
  /** Negativo = já passou do dia. */
  daysUntil: number;
}

/** Quem passou do dia do retorno há mais que isso já está em "não voltam há um tempo". */
const RETURN_OVERDUE_WINDOW_DAYS = 60;

/**
 * Clientes na hora do retorno: para cada serviço com prazo (services.return_days),
 * o último atendimento concluído daquele serviço + o prazo cai entre 60 dias atrás
 * e `aheadDays` à frente, e a cliente não tem nada marcado. Uma linha por cliente
 * (o retorno mais próximo), mais atrasados primeiro.
 */
export async function getReturnDueCustomers(aheadDays = 7, limit = 8): Promise<{ total: number; list: ReturnDueCustomer[] }> {
  const supabase = getSupabase();
  const today = todayDateStr();
  const services = unwrap(await supabase.from("services").select("id, name, return_days").not("return_days", "is", null));
  if (!services.length) return { total: 0, list: [] };
  const serviceById = new Map(services.map((s) => [s.id as string, s as { id: string; name: string; return_days: number }]));
  const longest = Math.max(...services.map((s) => Number(s.return_days)));

  const [completed, upcoming, archived] = await Promise.all([
    fetchAll<{ id: string; customer_id: string; service_id: string; appointment_date: string }>((from, to) =>
      supabase
        .from("appointments")
        .select("id, customer_id, service_id, appointment_date")
        .eq("status", "COMPLETED")
        .in("service_id", [...serviceById.keys()])
        .gte("appointment_date", addDaysToDateStr(today, -(longest + RETURN_OVERDUE_WINDOW_DAYS)))
        .lte("appointment_date", today)
        .order("id")
        .range(from, to)
    ),
    fetchAll<{ id: string; customer_id: string }>((from, to) =>
      supabase
        .from("appointments")
        .select("id, customer_id")
        .in("status", ["PENDING", "CONFIRMED"])
        .gte("appointment_date", today)
        .order("id")
        .range(from, to)
    ),
    getArchivedCustomerIds(),
  ]);

  const last = new Map<string, { customerId: string; serviceId: string; date: string }>();
  for (const a of completed) {
    const key = `${a.customer_id}|${a.service_id}`;
    const prev = last.get(key);
    if (!prev || a.appointment_date > prev.date) last.set(key, { customerId: a.customer_id, serviceId: a.service_id, date: a.appointment_date });
  }

  const booked = new Set(upcoming.map((a) => a.customer_id));
  const earliest = addDaysToDateStr(today, -RETURN_OVERDUE_WINDOW_DAYS);
  const latest = addDaysToDateStr(today, aheadDays);
  const best = new Map<string, { serviceName: string; lastVisit: string; dueDate: string }>();
  for (const { customerId, serviceId, date } of last.values()) {
    if (booked.has(customerId) || archived.has(customerId)) continue;
    const service = serviceById.get(serviceId)!;
    const dueDate = addDaysToDateStr(date, Number(service.return_days));
    if (dueDate < earliest || dueDate > latest) continue;
    const prev = best.get(customerId);
    if (!prev || dueDate < prev.dueDate) best.set(customerId, { serviceName: service.name, lastVisit: date, dueDate });
  }
  const sorted = [...best].sort((a, b) => a[1].dueDate.localeCompare(b[1].dueDate));
  if (!sorted.length) return { total: 0, list: [] };

  const top = sorted.slice(0, limit);
  const rows = unwrap(await supabase.from("customers").select("*").in("id", top.map(([id]) => id)));
  const byId = new Map(rows.map((r) => [r.id as string, toCustomer(r)]));
  const list = top.flatMap(([id, info]) => {
    const customer = byId.get(id);
    return customer ? [{ customer, ...info, daysUntil: diffInCalendarDays(info.dueDate, today) }] : [];
  });
  return { total: sorted.length, list };
}

export async function setCustomerArchived(id: string, archived: boolean): Promise<Customer | null> {
  const row = unwrap(
    await getSupabase()
      .from("customers")
      .update({ archived_at: archived ? new Date().toISOString() : null })
      .eq("id", id)
      .select("*")
      .maybeSingle()
  );
  return row ? toCustomer(row) : null;
}

export interface CustomerHistoryCounts {
  appointments: number;
  /** Agendamentos ainda por vir (PENDING/CONFIRMED de hoje em diante). */
  upcoming: number;
  sales: number;
  packages: number;
  records: number;
  cashEntries: number;
}

/** O que liga a ficha ao histórico. Com qualquer coisa aqui, a ficha só pode ser arquivada. */
export async function getCustomerHistoryCounts(id: string): Promise<CustomerHistoryCounts> {
  const supabase = getSupabase();
  const of = (table: string) => supabase.from(table).select("id", { count: "exact", head: true }).eq("customer_id", id);
  const counted = async (query: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const { count, error } = await query;
    if (error) throw new Error(error.message);
    return count ?? 0;
  };
  const [appointments, upcoming, sales, packages, records, cashEntries] = await Promise.all([
    counted(of("appointments")),
    counted(of("appointments").in("status", ["PENDING", "CONFIRMED"]).gte("appointment_date", todayDateStr())),
    counted(of("sales")),
    counted(of("customer_packages")),
    counted(of("customer_records")),
    counted(of("cash_entries")),
  ]);
  return { appointments, upcoming, sales, packages, records, cashEntries };
}

export function hasCustomerHistory(c: CustomerHistoryCounts): boolean {
  return c.appointments + c.sales + c.packages + c.records + c.cashEntries > 0;
}

export type DeleteCustomerResult = { ok: true } | { ok: false; error: string };

/**
 * Exclui de vez só a ficha sem histórico (a lista de espera vai junto, em cascata).
 * A FK do banco é a garantia final: se algo foi ligado à ficha entre a conferência
 * e o delete, o Postgres recusa e a resposta manda arquivar.
 */
export async function deleteCustomer(id: string): Promise<DeleteCustomerResult> {
  const blocked: DeleteCustomerResult = {
    ok: false,
    error: "Esta ficha tem histórico (agendamentos, compras, pacotes ou acompanhamento) e não pode ser excluída. Arquive em vez disso.",
  };
  if (hasCustomerHistory(await getCustomerHistoryCounts(id))) return blocked;
  const relatives = await getSupabase().from("customers").select("id", { count: "exact", head: true }).eq("phone_owner_id", id);
  if (relatives.error) throw new Error(relatives.error.message);
  if (relatives.count) {
    return { ok: false, error: "Outras fichas (parentes) usam o celular desta e ela não pode ser excluída. Arquive em vez disso." };
  }
  const result = await getSupabase().from("customers").delete().eq("id", id);
  if (result.error?.code === PG_FOREIGN_KEY_VIOLATION) return blocked;
  unwrap(result);
  return { ok: true };
}
