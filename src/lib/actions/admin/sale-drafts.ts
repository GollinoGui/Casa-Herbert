"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/require-admin";
import { deleteSaleDraft, invalidDraft, listSaleDrafts, saveSaleDraft, type SaleDraftInput } from "@/lib/data/sale-drafts";

function revalidateDraftPaths() {
  for (const path of ["/admin", "/admin/vendas", "/admin/estoque"]) revalidatePath(path);
}

export async function listSaleDraftsAction(customerId?: string) {
  await requireAdmin();
  return listSaleDrafts(customerId);
}

export async function saveSaleDraftAction(input: SaleDraftInput) {
  await requireAdmin();
  const error = invalidDraft(input);
  if (error) return { ok: false as const, error };
  const draft = await saveSaleDraft(input);
  if (!draft) return { ok: false as const, error: "Esta comanda já foi fechada ou excluída em outro aparelho." };
  revalidateDraftPaths();
  return { ok: true as const, draft };
}

export async function deleteSaleDraftAction(id: string) {
  await requireAdmin();
  await deleteSaleDraft(id);
  revalidateDraftPaths();
}
