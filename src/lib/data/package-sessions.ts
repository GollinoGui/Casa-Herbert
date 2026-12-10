import type { AppointmentStatus, AppointmentWithRelations, PackageOutcome, PackageSession } from "@/types";
import { fetchByIds, getSupabase, unwrap } from "@/lib/supabase/server";
import { hhmm } from "@/lib/supabase/mappers";

interface SessionRow {
  id: string;
  customer_package_id: string;
  appointment_date: string;
  start_time: string;
  status: AppointmentStatus;
  package_outcome: PackageOutcome | null;
  no_show: boolean | null;
}

/** Ocupa uma vaga do pacote: marcada, feita ou desmarcada que contou. Recusada e devolvida não. */
function takesSlot(s: Pick<SessionRow, "status" | "package_outcome">) {
  if (s.status === "REJECTED") return false;
  if (s.status === "CANCELLED") return s.package_outcome === "counted";
  return true;
}

function sortKey(s: SessionRow) {
  return `${s.appointment_date} ${hhmm(s.start_time)}`;
}

async function fetchSessions(packageIds: string[]) {
  const supabase = getSupabase();
  const [packages, rows] = await Promise.all([
    fetchByIds<any>(packageIds, async (ids) => unwrap(await supabase.from("customer_packages").select("id, sessions_total").in("id", ids))),
    fetchByIds<any>(packageIds, async (ids) =>
      unwrap(
        await supabase
          .from("appointments")
          .select("id, customer_package_id, appointment_date, start_time, status, package_outcome, no_show")
          .in("customer_package_id", ids)
      )
    ),
  ]);
  const totals = new Map<string, number>(packages.map((p: any) => [p.id, p.sessions_total]));
  const sorted = (rows as SessionRow[]).slice().sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  // A posição é a ordem cronológica entre as que ocupam vaga: remarcar reordena sozinho.
  const numbers = new Map<string, number>();
  const counters = new Map<string, number>();
  for (const s of sorted) {
    if (!takesSlot(s)) continue;
    const n = (counters.get(s.customer_package_id) ?? 0) + 1;
    counters.set(s.customer_package_id, n);
    numbers.set(s.id, n);
  }
  return { totals, sorted, numbers };
}

/** Preenche `packageSession` ("Sessão 2 de 4") nos atendimentos que são de pacote. */
export async function attachPackageSessions<T extends AppointmentWithRelations>(items: T[]): Promise<T[]> {
  const packageIds = [...new Set(items.map((a) => a.customerPackageId).filter((id): id is string => !!id))];
  if (!packageIds.length) return items;
  const { totals, numbers } = await fetchSessions(packageIds);
  for (const a of items) {
    const total = a.customerPackageId ? totals.get(a.customerPackageId) : undefined;
    if (total) a.packageSession = { number: numbers.get(a.id) ?? null, total };
  }
  return items;
}

/** Sessões de um pacote em ordem de data, com o número de cada uma. */
export async function listPackageSessions(packageId: string): Promise<PackageSession[]> {
  const { totals, sorted, numbers } = await fetchSessions([packageId]);
  const total = totals.get(packageId) ?? 0;
  return sorted
    .filter((s) => s.status !== "REJECTED")
    .map((s) => ({
      appointmentId: s.id,
      number: numbers.get(s.id) ?? null,
      total,
      date: s.appointment_date,
      startTime: hhmm(s.start_time),
      status: s.status,
      packageOutcome: s.package_outcome,
      noShow: !!s.no_show,
    }));
}
