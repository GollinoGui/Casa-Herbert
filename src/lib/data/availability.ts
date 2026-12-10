import type {
  AppointmentStatus,
  AppointmentWithRelations,
  AvailabilityResult,
  BlockedSlot,
  BusinessHourRule,
  Service,
  Settings,
  SpecialHours,
} from "@/types";
import { bookingRequestSchema, type BookingRequestInput } from "@/lib/booking/validators";
import {
  explainSlotRejection,
  getAvailableSlots as computeAvailableSlots,
  getEffectiveWindows,
  type BusyInterval,
  type GetAvailableSlotsParams,
  type SlotRejection,
} from "@/lib/booking/engine";
import { addDaysToDateStr, addMinutesToTime, nowTimeStr, todayDateStr } from "@/lib/utils/date-format";
import { getSupabase, PG_EXCLUSION_VIOLATION, unwrap } from "@/lib/supabase/server";
import {
  APPOINTMENT_WITH_RELATIONS,
  hhmm,
  toAppointmentWithRelations,
  toBlockedSlot,
  toBusinessHour,
  toService,
  toSettings,
  toSpecialHours,
} from "@/lib/supabase/mappers";
import { createCustomer, findOrCreateCustomer } from "./customers";
import { setAppointmentProducts } from "./professionals";

/** Tudo que o engine precisa para calcular qualquer dia dentro de [dateFrom, dateTo], buscado de uma vez. */
interface BookingContext {
  settings: Settings;
  businessHours: BusinessHourRule[];
  specialHours: SpecialHours[];
  blockedSlots: BlockedSlot[];
  appointments: { id: string; date: string; startTime: string; endTime: string }[];
}

async function loadBookingContext(dateFrom: string, dateTo: string): Promise<BookingContext> {
  const supabase = getSupabase();
  const [settings, businessHours, specialHours, blockedSlots, appointments] = await Promise.all([
    supabase.from("settings").select("*").eq("id", 1).single(),
    supabase.from("business_hours").select("*").eq("is_active", true),
    supabase
      .from("special_hours")
      .select("*, special_hours_ranges(*)")
      .gte("special_date", dateFrom)
      .lte("special_date", dateTo),
    supabase.from("blocked_slots").select("*").lte("start_date", dateTo).gte("end_date", dateFrom),
    supabase
      .from("appointments")
      .select("id, appointment_date, start_time, end_time")
      .gte("appointment_date", dateFrom)
      .lte("appointment_date", dateTo)
      .in("status", ["PENDING", "CONFIRMED"]),
  ]);

  return {
    settings: toSettings(unwrap(settings)),
    businessHours: unwrap(businessHours).map(toBusinessHour),
    specialHours: unwrap(specialHours).map(toSpecialHours),
    blockedSlots: unwrap(blockedSlots).map(toBlockedSlot),
    appointments: unwrap(appointments).map((a) => ({
      id: a.id as string,
      date: a.appointment_date as string,
      startTime: hhmm(a.start_time as string),
      endTime: hhmm(a.end_time as string),
    })),
  };
}

type ComputeOptions = { excludeAppointmentId?: string; ignoreMinAdvance?: boolean };

function engineParams(
  ctx: BookingContext,
  dateStr: string,
  durationMinutes: number,
  options: ComputeOptions = {}
): GetAvailableSlotsParams {
  const activeAppointments: BusyInterval[] = ctx.appointments
    .filter((a) => a.date === dateStr && a.id !== options.excludeAppointmentId)
    .map((a) => ({ startTime: a.startTime, endTime: a.endTime }));

  return {
    dateStr,
    durationMinutes,
    businessHours: ctx.businessHours,
    specialHours: ctx.specialHours,
    blockedSlots: ctx.blockedSlots,
    activeAppointments,
    settings: options.ignoreMinAdvance ? { ...ctx.settings, minAdvanceDays: 0 } : ctx.settings,
  };
}

function computeForDate(
  ctx: BookingContext,
  dateStr: string,
  durationMinutes: number,
  options: ComputeOptions = {}
): AvailabilityResult {
  return computeAvailableSlots(engineParams(ctx, dateStr, durationMinutes, options));
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

function joinPtBR(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}

function describeRejection(r: SlotRejection, startTime: string, durationMinutes: number): string {
  switch (r.code) {
    case "PAST_DATE":
      return "Essa data já passou.";
    case "TOO_SOON":
      return "Essa data está antes da antecedência mínima.";
    case "PAST_TIME":
      return "Esse horário de hoje já passou.";
    case "CLOSED_DAY":
      return "O salão não atende nesse dia. Para abrir uma exceção, use Horários especiais.";
    case "BLOCKED_DAY":
      return "Esse dia está bloqueado inteiro em Bloqueios.";
    case "OUTSIDE_HOURS":
      return `O serviço dura ${formatDuration(durationMinutes)}: começando às ${startTime}, termina às ${r.endTime} e passa do horário de atendimento desse dia (${joinPtBR(
        r.windows.map((w) => `${w.startTime} às ${w.endTime}`)
      )}).`;
    case "OFF_GRID":
      return `A agenda anda de ${r.stepMinutes} em ${r.stepMinutes} minutos a partir da abertura. Escolha um dos horários abaixo.`;
    case "CONFLICT":
      return `Bate com outro agendamento das ${r.startTime} às ${r.endTime}${
        r.bufferMinutes ? `, contando ${r.bufferMinutes} min de intervalo entre atendimentos` : ""
      }.`;
    case "BLOCKED":
      return `Esse horário está bloqueado das ${r.startTime} às ${r.endTime} (Bloqueios).`;
  }
}

/**
 * Recusa com o motivo e os horários em que o serviço cabe no dia, os dois tirados do
 * engine com os mesmos dados da validação.
 */
function slotRejected(params: GetAvailableSlotsParams, startTime: string): CreateAppointmentResult {
  const rejection = explainSlotRejection(params, startTime);
  const freeTimes = computeAvailableSlots(params).slots.map((s) => s.startTime);
  const message = rejection
    ? describeRejection(rejection, startTime, params.durationMinutes)
    : "Esse horário acabou de ser ocupado. Escolha outro.";
  return { ok: false, error: "SLOT_NO_LONGER_AVAILABLE", message, freeTimes };
}

async function getActiveService(serviceId: string): Promise<Service | null> {
  const row = unwrap(
    await getSupabase().from("services").select("*").eq("id", serviceId).eq("is_active", true).maybeSingle()
  );
  return row ? toService(row) : null;
}

/**
 * Espelha a RPC `get_available_slots(date, service_id)`. Toda a regra
 * vive em lib/booking/engine.ts — este módulo só busca os dados brutos.
 */
export async function getAvailableSlotsForService(
  dateStr: string,
  serviceId: string
): Promise<AvailabilityResult> {
  const [service, ctx] = await Promise.all([getActiveService(serviceId), loadBookingContext(dateStr, dateStr)]);
  if (!service) {
    return { bookable: false, reason: "CLOSED", slots: [] };
  }
  return computeForDate(ctx, dateStr, service.durationMinutes);
}

const NEXT_AVAILABLE_SEARCH_DAYS = 60;

/**
 * Procura, a partir de (e incluindo) `fromDateStr`, o primeiro horário livre —
 * mesma regra do engine aplicada dia a dia sobre um único carregamento do período.
 * Só serve de sugestão de UX; a data escolhida ainda passa pela revalidação normal.
 */
export async function findNextOpening(
  fromDateStr: string,
  serviceId: string
): Promise<{ date: string; startTime: string } | null> {
  return (await findNextOpenings(fromDateStr, serviceId, 1))[0] ?? null;
}

/**
 * Os primeiros horários livres de até `limit` dias diferentes (um por dia) — dá à pessoa
 * opções espalhadas pela semana em vez de quatro horários colados na mesma manhã.
 */
export async function findNextOpenings(
  fromDateStr: string,
  serviceId: string,
  limit: number
): Promise<{ date: string; startTime: string }[]> {
  const lastDate = addDaysToDateStr(fromDateStr, NEXT_AVAILABLE_SEARCH_DAYS - 1);
  const [service, ctx] = await Promise.all([getActiveService(serviceId), loadBookingContext(fromDateStr, lastDate)]);
  if (!service) return [];

  const openings: { date: string; startTime: string }[] = [];
  let candidate = fromDateStr;
  for (let i = 0; i < NEXT_AVAILABLE_SEARCH_DAYS && openings.length < limit; i++) {
    const result = computeForDate(ctx, candidate, service.durationMinutes);
    if (result.bookable && result.slots.length > 0) openings.push({ date: candidate, startTime: result.slots[0].startTime });
    candidate = addDaysToDateStr(candidate, 1);
  }
  return openings;
}

export async function findNextAvailableDate(fromDateStr: string, serviceId: string): Promise<string | null> {
  return (await findNextOpening(fromDateStr, serviceId))?.date ?? null;
}

export type CreateAppointmentResult =
  | { ok: true; appointment: AppointmentWithRelations }
  /** message/freeTimes: motivo exato e horários livres do dia, quando a recusa é de horário. */
  | { ok: false; error: string; message?: string; freeTimes?: string[] };

const SLOT_TAKEN: CreateAppointmentResult = { ok: false, error: "SLOT_NO_LONGER_AVAILABLE" };

/**
 * A checagem do engine acontece antes, mas quem garante de verdade sob concorrência é o
 * banco: EXCLUDE em appointments (sobreposição) e o trigger SLOT_BLOCKED (bloqueio manual).
 */
export function isSlotConflictError(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === PG_EXCLUSION_VIOLATION || !!error.message?.includes("SLOT_BLOCKED"));
}

/**
 * Espelha a RPC `create_appointment(...)`. Revalida tudo do zero no servidor —
 * nunca confia no que o client mostrou antes.
 */
export async function createAppointment(rawInput: BookingRequestInput): Promise<CreateAppointmentResult> {
  const parsed = bookingRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }
  const input = parsed.data;

  const [service, ctx] = await Promise.all([
    getActiveService(input.serviceId),
    loadBookingContext(input.date, input.date),
  ]);
  if (!service) return { ok: false, error: "Serviço indisponível." };

  const availability = computeForDate(ctx, input.date, service.durationMinutes);
  if (!availability.slots.some((s) => s.startTime === input.startTime)) return SLOT_TAKEN;

  const customer = await findOrCreateCustomer({
    fullName: input.customerName,
    phone: input.customerPhone,
    email: input.customerEmail || null,
  });

  return insertAppointment({
    customer_id: customer.id,
    service_id: service.id,
    appointment_date: input.date,
    start_time: input.startTime,
    end_time: addMinutesToTime(input.startTime, service.durationMinutes),
    status: "PENDING",
    customer_notes: input.notes || null,
    price_cents: service.priceCents,
  });
}

async function insertAppointment(row: Record<string, unknown>): Promise<CreateAppointmentResult> {
  const result = await getSupabase().from("appointments").insert(row).select(APPOINTMENT_WITH_RELATIONS).single();
  if (isSlotConflictError(result.error)) return SLOT_TAKEN;
  return { ok: true, appointment: toAppointmentWithRelations(unwrap(result)) };
}

async function moveAppointment(id: string, changes: Record<string, unknown>): Promise<CreateAppointmentResult> {
  const result = await getSupabase()
    .from("appointments")
    .update(changes)
    .eq("id", id)
    .select(APPOINTMENT_WITH_RELATIONS)
    .single();
  if (isSlotConflictError(result.error)) return SLOT_TAKEN;
  return { ok: true, appointment: toAppointmentWithRelations(unwrap(result)) };
}

async function getAppointmentForMove(
  id: string
): Promise<{ status: AppointmentStatus; service: Service; packageExpiresOn: string | null } | null> {
  const supabase = getSupabase();
  const row = unwrap(
    await supabase.from("appointments").select("status, customer_package_id, service:services(*)").eq("id", id).maybeSingle()
  );
  if (!row) return null;
  const pkg = row.customer_package_id
    ? unwrap(await supabase.from("customer_packages").select("expires_on").eq("id", row.customer_package_id).maybeSingle())
    : null;
  return { status: row.status as AppointmentStatus, service: toService(row.service), packageExpiresOn: pkg?.expires_on ?? null };
}

export async function rescheduleAppointment(
  id: string,
  newDate: string,
  newStartTime: string
): Promise<CreateAppointmentResult> {
  const [appointment, ctx] = await Promise.all([getAppointmentForMove(id), loadBookingContext(newDate, newDate)]);
  if (!appointment) return { ok: false, error: "Agendamento não encontrado." };

  const availability = computeForDate(ctx, newDate, appointment.service.durationMinutes, { excludeAppointmentId: id });
  if (!availability.slots.some((s) => s.startTime === newStartTime)) return SLOT_TAKEN;

  return moveAppointment(id, {
    appointment_date: newDate,
    start_time: newStartTime,
    end_time: addMinutesToTime(newStartTime, appointment.service.durationMinutes),
    status: "PENDING",
    confirmed_at: null,
  });
}

/*
 * As duas funções administrativas abaixo ignoram `minAdvanceDays` de propósito —
 * agendamento manual/walk-in feito pelo próprio Herbert não precisa respeitar a
 * antecedência mínima pensada pro cliente no site público (mas continua respeitando
 * data passada, dias fechados, buffer e conflito de horário, que vêm do mesmo
 * lib/booking/engine.ts inalterado).
 */

/** Data e horário já passaram no fuso do salão. */
export function isPastMoment(date: string, startTime: string, today = todayDateStr(), nowTime = nowTimeStr()): boolean {
  return date < today || (date === today && startTime <= nowTime);
}

export interface AdminCreateAppointmentInput {
  serviceId: string;
  date: string;
  startTime: string;
  priceCentsOverride?: number | null;
  customerId?: string;
  /** `sharePhone`: parente da titular do número, com ficha própria no mesmo celular. */
  newCustomer?: { fullName: string; phone: string; email?: string | null; sharePhone?: boolean };
  adminNotes?: string | null;
  status?: Extract<AppointmentStatus, "PENDING" | "CONFIRMED">;
  professionalId?: string | null;
  discountCents?: number;
  /** Produtos que o cliente já vai levar — viram itens da venda ao finalizar o atendimento. */
  products?: { productId: string; quantity: number }[];
  /**
   * Atendimento que já aconteceu e não foi lançado no dia (só o administrador). Não passa
   * pelo engine: é registro do que houve, não reserva de horário. Entra CONFIRMED para ser
   * concluído pelo fluxo normal (venda, "Concluir sem venda" ou sessão de pacote).
   */
  pastVisit?: boolean;
}

/**
 * Cria um agendamento diretamente pelo admin (ex: cliente que liga ou aparece sem ter
 * passado pelo fluxo público). Diferente de createAppointment(): aceita cliente novo ou
 * existente, preço combinado na hora, e status inicial (default CONFIRMED — é o próprio
 * Herbert confirmando, não faz sentido nascer PENDING esperando confirmação dele mesmo).
 */
export async function adminCreateAppointment(input: AdminCreateAppointmentInput): Promise<CreateAppointmentResult> {
  if (!input.customerId && !input.newCustomer) {
    return { ok: false, error: "Selecione um cliente ou informe os dados de um novo cliente." };
  }

  const [service, ctx] = await Promise.all([getActiveService(input.serviceId), loadBookingContext(input.date, input.date)]);
  if (!service) return { ok: false, error: "Serviço indisponível." };

  const priceCents = input.priceCentsOverride !== undefined ? input.priceCentsOverride : service.priceCents;
  const discountCents = input.discountCents ?? 0;
  if (!Number.isInteger(discountCents) || discountCents < 0) {
    return { ok: false, error: "O desconto não pode ser negativo." };
  }

  if (input.pastVisit) {
    if (!isPastMoment(input.date, input.startTime)) {
      return { ok: false, error: "Esse horário ainda não passou. Para um atendimento futuro, agende normalmente." };
    }
  } else {
    const params = engineParams(ctx, input.date, service.durationMinutes, { ignoreMinAdvance: true });
    if (!computeAvailableSlots(params).slots.some((s) => s.startTime === input.startTime)) {
      return slotRejected(params, input.startTime);
    }
  }

  // Cliente novo só é gravado depois de o horário passar, para não sobrar cadastro de uma tentativa recusada.
  let customerId = input.customerId;
  if (!customerId && input.newCustomer?.sharePhone) {
    const created = await createCustomer({ ...input.newCustomer, email: input.newCustomer.email ?? null });
    if (!created.ok) return { ok: false, error: created.error };
    customerId = created.customer.id;
  } else if (!customerId && input.newCustomer) {
    customerId = (await findOrCreateCustomer(input.newCustomer)).id;
  } else if (!unwrap(await getSupabase().from("customers").select("id").eq("id", customerId!).maybeSingle())) {
    return { ok: false, error: "Cliente não encontrado." };
  }

  const now = new Date().toISOString();
  const status = input.pastVisit ? "CONFIRMED" : input.status ?? "CONFIRMED";
  const result = await insertAppointment({
    customer_id: customerId,
    service_id: service.id,
    appointment_date: input.date,
    start_time: input.startTime,
    end_time: addMinutesToTime(input.startTime, service.durationMinutes),
    status,
    admin_notes: input.adminNotes || null,
    price_cents: priceCents,
    discount_cents: discountCents,
    professional_id: input.professionalId || null,
    confirmed_at: status === "CONFIRMED" ? now : null,
  });
  if (result.ok && input.products?.length) {
    await setAppointmentProducts(result.appointment.id, input.products);
  }
  return result;
}

/**
 * Reagenda pelo admin (drag no calendário). Diferente de rescheduleAppointment(): não
 * reseta o status para PENDING nem zera confirmedAt — é o próprio Herbert reorganizando
 * a agenda, não o cliente pedindo um novo horário que precisa ser reconfirmado.
 */
export async function adminRescheduleAppointment(
  id: string,
  newDate: string,
  newStartTime: string
): Promise<CreateAppointmentResult> {
  const [appointment, ctx] = await Promise.all([getAppointmentForMove(id), loadBookingContext(newDate, newDate)]);
  if (!appointment) return { ok: false, error: "Agendamento não encontrado." };
  if (appointment.status !== "PENDING" && appointment.status !== "CONFIRMED") {
    return { ok: false, error: "Só é possível reagendar agendamentos pendentes ou confirmados." };
  }
  if (appointment.packageExpiresOn && newDate > appointment.packageExpiresOn) {
    const limit = appointment.packageExpiresOn.split("-").reverse().join("/");
    return { ok: false, error: `O pacote vale até ${limit}. Escolha uma data até lá ou use “Mudar validade” em Pacotes.` };
  }

  const params = engineParams(ctx, newDate, appointment.service.durationMinutes, {
    excludeAppointmentId: id,
    ignoreMinAdvance: true,
  });
  if (!computeAvailableSlots(params).slots.some((s) => s.startTime === newStartTime)) {
    return slotRejected(params, newStartTime);
  }

  return moveAppointment(id, {
    appointment_date: newDate,
    start_time: newStartTime,
    end_time: addMinutesToTime(newStartTime, appointment.service.durationMinutes),
  });
}

export interface AdminFreeTimes {
  times: string[];
  /** Horário de atendimento do dia (padrão semanal ou horário especial): explica por que um horário não aparece. */
  windows: { startTime: string; endTime: string }[];
}

/** Horários em que o serviço cabe no dia, pela regra do agendamento manual (sem antecedência mínima). */
export async function adminFreeTimes(serviceId: string, date: string): Promise<AdminFreeTimes> {
  const [service, ctx] = await Promise.all([getActiveService(serviceId), loadBookingContext(date, date)]);
  if (!service) return { times: [], windows: [] };
  const params = engineParams(ctx, date, service.durationMinutes, { ignoreMinAdvance: true });
  return {
    times: computeAvailableSlots(params).slots.map((s) => s.startTime),
    windows: getEffectiveWindows(date, params.businessHours, params.specialHours).map((w) => ({ startTime: w.startTime, endTime: w.endTime })),
  };
}

export type SessionSlotProblem = "PAST_DATE" | "CLOSED" | "TAKEN";

export interface SessionSlotIssue {
  problem: SessionSlotProblem;
  /** Motivo exato, o mesmo texto da recusa do "Novo agendamento". */
  message: string;
  /** Horários em que o serviço cabe nesse dia, já contando as outras sessões da série. */
  freeTimes: string[];
}

/**
 * Confere as datas de uma série de sessões (pacote) com a mesma regra do agendamento
 * manual: sem antecedência mínima, mas com dia fechado, bloqueio, buffer e conflito —
 * inclusive entre as próprias sessões da série. Só sugestão: quem grava revalida no banco.
 */
export async function checkPackageSessionSlots(
  serviceId: string,
  sessions: { date: string; startTime: string }[]
): Promise<(SessionSlotIssue | null)[]> {
  if (!sessions.length) return [];
  const dates = sessions.map((s) => s.date).sort();
  const [service, ctx] = await Promise.all([getActiveService(serviceId), loadBookingContext(dates[0], dates[dates.length - 1])]);
  if (!service) return sessions.map(() => ({ problem: "CLOSED" as const, message: "O serviço do pacote está desativado.", freeTimes: [] }));

  return sessions.map((session, i) => {
    const params = engineParams(ctx, session.date, service.durationMinutes, { ignoreMinAdvance: true });
    const result = computeAvailableSlots(params);
    let issue: SessionSlotIssue | null = null;
    if (!result.slots.some((s) => s.startTime === session.startTime)) {
      const rejection = explainSlotRejection(params, session.startTime);
      issue = {
        problem: result.reason === "PAST_DATE" ? "PAST_DATE" : result.reason === "CLOSED" ? "CLOSED" : "TAKEN",
        message: rejection
          ? describeRejection(rejection, session.startTime, service.durationMinutes)
          : "Esse horário não está livre.",
        freeTimes: result.slots.map((s) => s.startTime),
      };
    } else {
      ctx.appointments.push({
        id: `serie-${i}`,
        date: session.date,
        startTime: session.startTime,
        endTime: addMinutesToTime(session.startTime, service.durationMinutes),
      });
    }
    return issue;
  });
}
