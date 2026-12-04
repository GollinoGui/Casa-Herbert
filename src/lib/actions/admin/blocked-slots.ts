"use server";

import { requireStaff } from "@/lib/auth/require-admin";
import { revalidatePath } from "next/cache";
import { blockSlotSchema } from "@/lib/booking/validators";
import { createBlockedSlot, deleteBlockedSlot, getBlockedSlots, type CreateBlockedSlotInput } from "@/lib/data/blocked-slots";

export async function listBlockedSlotsAction() {
  await requireStaff();
  return getBlockedSlots();
}

export async function createBlockedSlotAction(input: CreateBlockedSlotInput) {
  await requireStaff();
  const parsed = blockSlotSchema.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Bloqueio inválido.");
  const result = await createBlockedSlot(parsed.data);
  revalidatePath("/admin/bloqueios");
  revalidatePath("/admin/agenda");
  return result;
}

export async function deleteBlockedSlotAction(id: string) {
  await requireStaff();
  await deleteBlockedSlot(id);
  revalidatePath("/admin/bloqueios");
  revalidatePath("/admin/agenda");
}
