import type { AppointmentStatus, ProductReservation } from "@/types";
import { fetchAll, fetchByIds, getSupabase, unwrap } from "@/lib/supabase/server";
import { hhmm } from "@/lib/supabase/mappers";

/**
 * Separado = produto em `appointment_products` de agendamento pendente ou confirmado.
 * Não existe status próprio: concluir, cancelar ou recusar o atendimento libera sozinho.
 */
export async function getProductReservations(): Promise<ProductReservation[]> {
  const supabase = getSupabase();
  const appts = await fetchAll<Record<string, any>>((from, to) =>
    supabase
      .from("appointments")
      .select("id, appointment_date, start_time, status, customer:customers(full_name, phone), service:services(name)")
      .in("status", ["PENDING", "CONFIRMED"])
      .order("appointment_date")
      .order("start_time")
      .order("id")
      .range(from, to)
  );
  if (appts.length === 0) return [];

  const lines = await fetchByIds(
    appts.map((a) => a.id as string),
    async (ids) =>
      unwrap(
        await supabase
          .from("appointment_products")
          .select("appointment_id, product_id, quantity, product:products(name, price_cents)")
          .in("appointment_id", ids)
      ) as Record<string, any>[]
  );

  const byAppointment = new Map<string, ProductReservation["items"]>();
  for (const l of lines) {
    const items = byAppointment.get(l.appointment_id) ?? [];
    items.push({ productId: l.product_id, quantity: l.quantity, name: l.product?.name ?? "Produto", priceCents: l.product?.price_cents ?? 0 });
    byAppointment.set(l.appointment_id, items);
  }

  return appts
    .filter((a) => byAppointment.has(a.id))
    .map((a) => ({
      appointmentId: a.id,
      date: a.appointment_date,
      startTime: hhmm(a.start_time),
      status: a.status as AppointmentStatus,
      customerName: a.customer?.full_name ?? "Cliente",
      customerPhone: a.customer?.phone ?? "",
      serviceName: a.service?.name ?? "",
      items: byAppointment.get(a.id)!.sort((x, y) => x.name.localeCompare(y.name, "pt-BR")),
    }));
}
