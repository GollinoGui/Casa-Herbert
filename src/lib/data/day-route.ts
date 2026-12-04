import type { AppointmentWithRelations } from "@/types";
import { listAppointments } from "@/lib/data/appointments";
import { packageSessionLabel } from "@/lib/utils/package-session";

export interface DayRouteItem {
  appointment: AppointmentWithRelations;
  /** "Sessão 3 de 6" quando o atendimento é de pacote. */
  packageLabel: string | null;
}

/** Atendimentos ainda marcados do dia, com a posição de cada sessão no pacote. */
export async function getDayRoute(date: string): Promise<DayRouteItem[]> {
  const appointments = await listAppointments({ status: ["PENDING", "CONFIRMED"], dateFrom: date, dateTo: date });
  return appointments.map((appointment) => ({ appointment, packageLabel: packageSessionLabel(appointment) }));
}

