import type { AppointmentWithRelations } from "@/types";

/** "Sessão 2 de 4" para atendimento de pacote; null para avulso ou sessão devolvida. */
export function packageSessionLabel(a: Pick<AppointmentWithRelations, "packageSession">): string | null {
  const s = a.packageSession;
  return s?.number ? `Sessão ${s.number} de ${s.total}` : null;
}

/** Nome do serviço com a sessão do pacote, para listas: "Terapia Capilar · sessão 2/4". */
export function serviceWithSession(a: Pick<AppointmentWithRelations, "packageSession" | "service">): string {
  const s = a.packageSession;
  return s?.number ? `${a.service.name} · sessão ${s.number}/${s.total}` : a.service.name;
}
