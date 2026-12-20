import type { AppointmentStatus, ProductReservation } from "@/types";
import { fetchAll, fetchByIds, getSupabase, unwrap } from "@/lib/supabase/server";
import { hhmm } from "@/lib/supabase/mappers";
import { listSaleDrafts } from "@/lib/data/sale-drafts";

/**
 * Separado = produto em `appointment_products` de agendamento pendente ou confirmado, ou produto de
 * comanda aberta (`sale_drafts`). Não existe status próprio: finalizar, cancelar ou recusar o
 * atendimento libera, e fechar ou excluir a comanda também.
 */
export async function getProductReservations(): Promise<ProductReservation[]> {
  const [fromAppointments, fromTabs] = await Promise.all([appointmentReservations(), tabReservations()]);
  // Sem dia combinado vai para o fim, na ordem em que a comanda foi aberta.
  return [...fromAppointments, ...fromTabs].sort((a, b) =>
    a.date === b.date ? (a.startTime ?? "99").localeCompare(b.startTime ?? "99") : !a.date ? 1 : !b.date ? -1 : a.date.localeCompare(b.date)
  );
}

async function tabReservations(): Promise<ProductReservation[]> {
  const drafts = await listSaleDrafts();
  return drafts
    .map((d) => ({
      id: d.id,
      source: "tab" as const,
      date: d.pickupDate,
      startTime: null,
      status: null,
      customerName: d.customerName,
      customerPhone: d.customerPhone,
      serviceName: d.items.filter((l) => l.type !== "product").map((l) => l.description).join(", "),
      items: d.items
        .filter((l) => l.type === "product" && l.refId)
        .map((l) => ({ productId: l.refId!, quantity: l.quantity, name: l.description, priceCents: l.unitPriceCents }))
        .sort((x, y) => x.name.localeCompare(y.name, "pt-BR")),
    }))
    .filter((r) => r.items.length > 0);
}

async function appointmentReservations(): Promise<ProductReservation[]> {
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
      id: a.id,
      source: "appointment" as const,
      date: a.appointment_date,
      startTime: hhmm(a.start_time),
      status: a.status as AppointmentStatus,
      customerName: a.customer?.full_name ?? "Cliente",
      customerPhone: a.customer?.phone ?? "",
      serviceName: a.service?.name ?? "",
      items: byAppointment.get(a.id)!.sort((x, y) => x.name.localeCompare(y.name, "pt-BR")),
    }));
}
