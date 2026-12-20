import type { SaleDraft, SaleDraftLine } from "@/types";
import { fetchAll, getSupabase, unwrap } from "@/lib/supabase/server";

const SELECT = "*, customer:customers(full_name, phone)";

export interface SaleDraftInput {
  /** Ausente = comanda nova. */
  id?: string | null;
  customerId: string;
  items: SaleDraftLine[];
  discount: SaleDraft["discount"];
  professionalId: string | null;
  pickupDate: string | null;
  notes: string | null;
}

function toDraft(r: Record<string, any>): SaleDraft {
  return {
    id: r.id,
    customerId: r.customer_id,
    customerName: r.customer?.full_name ?? "Cliente",
    customerPhone: r.customer?.phone ?? "",
    items: (r.items ?? []) as SaleDraftLine[],
    discount: r.discount ?? null,
    professionalId: r.professional_id,
    pickupDate: r.pickup_date,
    notes: r.notes,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Comandas abertas, a mais antiga primeiro (é a que está esperando há mais tempo na prateleira). */
export async function listSaleDrafts(customerId?: string): Promise<SaleDraft[]> {
  const rows = await fetchAll<Record<string, any>>((from, to) => {
    let query = getSupabase().from("sale_drafts").select(SELECT);
    if (customerId) query = query.eq("customer_id", customerId);
    return query.order("created_at").order("id").range(from, to);
  });
  return rows.map(toDraft);
}

const TYPES = new Set(["service", "product", "custom"]);

/** O cliente manda as linhas direto: só passa o que o register_sale aceitaria depois. */
export function invalidDraft(input: SaleDraftInput): string | null {
  if (!input.customerId) return "Escolha o cliente: a comanda fica no nome dele.";
  if (!Array.isArray(input.items) || input.items.length === 0) return "Adicione ao menos um item.";
  if (input.items.length > 100) return "Itens demais numa comanda só.";
  for (const l of input.items) {
    if (!l || !TYPES.has(l.type)) return "Item inválido na comanda.";
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 999) return "Quantidade inválida na comanda.";
    if (!Number.isInteger(l.unitPriceCents) || l.unitPriceCents < 0) return "Valor inválido na comanda.";
    if (l.type !== "custom" && (typeof l.refId !== "string" || !l.refId)) return "Item inválido na comanda.";
    if (typeof l.description !== "string" || !l.description.trim()) return "Descreva o item avulso.";
  }
  const d = input.discount;
  if (d && !(d.kind === "amount" ? Number.isInteger(d.cents) && d.cents >= 0 : d.kind === "percent" && Number.isInteger(d.bps) && d.bps >= 0 && d.bps <= 10_000)) {
    return "Desconto inválido.";
  }
  if (input.pickupDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.pickupDate)) return "Data de retirada inválida.";
  return null;
}

export async function saveSaleDraft(input: SaleDraftInput): Promise<SaleDraft | null> {
  const row = {
    customer_id: input.customerId,
    items: input.items.map((l) => ({
      type: l.type,
      refId: l.type === "custom" ? null : l.refId,
      description: l.description.trim(),
      unitPriceCents: l.unitPriceCents,
      quantity: l.quantity,
    })),
    discount: input.discount && (input.discount.kind === "percent" ? input.discount.bps : input.discount.cents) > 0 ? input.discount : null,
    professional_id: input.professionalId || null,
    pickup_date: input.pickupDate || null,
    notes: input.notes?.trim() || null,
  };
  const supabase = getSupabase();
  if (!input.id) return toDraft(unwrap(await supabase.from("sale_drafts").insert(row).select(SELECT).single()));
  // Fechada em outro aparelho enquanto esta tela estava aberta: não recria.
  const updated = unwrap(await supabase.from("sale_drafts").update(row).eq("id", input.id).select(SELECT).maybeSingle());
  return updated ? toDraft(updated) : null;
}

export async function deleteSaleDraft(id: string): Promise<void> {
  unwrap(await getSupabase().from("sale_drafts").delete().eq("id", id));
}
