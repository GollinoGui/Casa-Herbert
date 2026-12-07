"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/require-admin";
import { closeCashDrawer, getCashDrawerPreview, openCashDrawer } from "@/lib/data/cash-closings";

// Sem countedCents = a gaveta bateu com o esperado, calculado aqui na hora de gravar.
const closeSchema = z.object({
  countedCents: z.number().int().min(0, "Informe quanto tem na gaveta.").optional(),
  withdrawnCents: z.number().int().min(0),
  openingCents: z.number().int().min(0).optional(),
  postDifference: z.boolean(),
  notes: z.string().trim().max(500).optional(),
});

const openSchema = z.object({
  countedCents: z.number().int().min(0, "Informe quanto tem de troco na gaveta.").optional(),
  postDifference: z.boolean(),
  notes: z.string().trim().max(500).optional(),
});

function revalidateCashPaths() {
  revalidatePath("/admin");
  revalidatePath("/admin/financeiro");
  revalidatePath("/admin/caixa");
  revalidatePath("/admin/relatorios");
}

export async function getCashDrawerPreviewAction(openingCents = 0) {
  await requireAdmin();
  return getCashDrawerPreview(Number.isInteger(openingCents) && openingCents >= 0 ? openingCents : 0);
}

export async function closeCashDrawerAction(input: z.infer<typeof closeSchema>) {
  await requireAdmin();
  const parsed = closeSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const { countedCents, ...rest } = parsed.data;
  const counted = countedCents ?? Math.max(0, (await getCashDrawerPreview(rest.openingCents ?? 0)).expectedCents);
  if (rest.withdrawnCents > counted) return { ok: false as const, error: "A retirada não pode passar do que tem na gaveta." };
  const result = await closeCashDrawer({ ...rest, countedCents: counted });
  if (result.ok) revalidateCashPaths();
  return result;
}

export async function openCashDrawerAction(input: z.infer<typeof openSchema>) {
  await requireAdmin();
  const parsed = openSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const { countedCents, ...rest } = parsed.data;
  let counted = countedCents;
  if (counted == null) {
    const preview = await getCashDrawerPreview();
    counted = preview.firstClosing ? 0 : Math.max(0, preview.expectedCents);
  }
  const result = await openCashDrawer({ ...rest, countedCents: counted });
  if (result.ok) revalidateCashPaths();
  return result;
}
