"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireAdmin, requireStaff } from "@/lib/auth/require-admin";
import { getAppointmentById } from "@/lib/data/appointments";
import { getReminderRules, markAppointmentMessages } from "@/lib/data/reminders";
import { pendingEntryFor } from "@/lib/reminders/queue";
import { buildReminderMessage } from "@/lib/booking/whatsapp";
import { nowTimeStr, todayDateStr } from "@/lib/utils/date-format";
import {
  WAHA_SEND_ERROR_LABELS,
  getWahaConnection,
  getWahaQrCode,
  logoutWahaSession,
  sendWahaText,
  startWahaSession,
  type WahaConnection,
} from "@/lib/whatsapp/waha";

export type WhatsAppConnectionView = WahaConnection & { qr: string | null };

export async function getWhatsAppConnectionAction(): Promise<WhatsAppConnectionView> {
  await requireAdmin();
  const connection = await getWahaConnection();
  const qr = connection.status === "SCAN_QR_CODE" ? await getWahaQrCode() : null;
  return { ...connection, qr };
}

export async function startWhatsAppSessionAction(): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin();
  try {
    await startWahaSession();
    return { ok: true };
  } catch (error) {
    console.error("[waha] iniciar sessão:", error instanceof Error ? error.message : error);
    return { ok: false, error: "Não foi possível ligar o WhatsApp. Confira se o WAHA está no ar." };
  }
}

export async function logoutWhatsAppSessionAction(): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin();
  try {
    await logoutWahaSession();
    return { ok: true };
  } catch (error) {
    console.error("[waha] desconectar:", error instanceof Error ? error.message : error);
    return { ok: false, error: "Não foi possível desconectar o WhatsApp. Confira se o WAHA está no ar." };
  }
}

const sendSchema = z.object({
  // Não exige uuid: os ids do modo demonstração não são. A busca no banco recusa id inválido.
  appointmentId: z.string().min(1).max(64),
  ruleId: z.string().regex(/^[a-z0-9-]{1,40}$/),
});

/**
 * Manda pelo WAHA a mensagem da fila do Início. O texto é montado aqui, a partir
 * da regra e do agendamento gravados — o navegador só diz qual item da fila.
 * Só manda se aquela regra ainda for a pendente do agendamento: duas abas abertas
 * ou um clique duplo não mandam a mesma mensagem duas vezes.
 */
export async function sendReminderAction(
  appointmentId: string,
  ruleId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireStaff();
  const input = sendSchema.parse({ appointmentId, ruleId });

  const [appointment, rules] = await Promise.all([getAppointmentById(input.appointmentId), getReminderRules()]);
  if (!appointment) return { ok: false, error: "Agendamento não encontrado." };
  const now = nowTimeStr();
  const entry = pendingEntryFor(rules, appointment, `${todayDateStr()} ${now}`);
  if (!entry || entry.rule.id !== input.ruleId) {
    revalidatePath("/admin");
    return { ok: false, error: "Esta mensagem já foi enviada ou não está mais na hora." };
  }

  const text = buildReminderMessage(entry.rule.template, appointment, appointment.customer, appointment.service, now);
  const result = await sendWahaText(appointment.customer.phone, text);
  if (!result.ok) return { ok: false, error: WAHA_SEND_ERROR_LABELS[result.error] };

  await markAppointmentMessages(appointment.id, [entry.rule.id], true);
  revalidatePath("/admin");
  return { ok: true };
}
