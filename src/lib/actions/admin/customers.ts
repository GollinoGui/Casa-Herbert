"use server";

import { requireAdmin, requireStaff } from "@/lib/auth/require-admin";
import { revalidatePath } from "next/cache";
import {
  createCustomer,
  deleteCustomer,
  getCustomerAppointments,
  getCustomerHistoryCounts,
  getCustomers,
  updateCustomer,
  setCustomerArchived,
  updateCustomerNotes,
  type DeleteCustomerResult,
  type SaveCustomerResult,
} from "@/lib/data/customers";
import { customerFormSchema } from "@/lib/booking/validators";

export async function updateCustomerNotesAction(id: string, notes: string) {
  await requireStaff();
  const customer = await updateCustomerNotes(id, notes);
  revalidatePath("/admin/clientes");
  return customer;
}

export async function listCustomersAction() {
  await requireStaff();
  return getCustomers();
}

export async function getCustomerAppointmentsAction(customerId: string) {
  await requireStaff();
  return getCustomerAppointments(customerId);
}

export async function saveCustomerAction(
  id: string | null,
  input: { fullName: string; phone: string; email: string; birthDate?: string; sharePhone?: boolean }
): Promise<SaveCustomerResult> {
  await requireStaff();
  const parsed = customerFormSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  const values = {
    ...parsed.data,
    email: parsed.data.email || null,
    // Campo ausente (formulário antigo) não apaga o aniversário já gravado.
    birthDate: input.birthDate === undefined ? undefined : parsed.data.birthDate || null,
    sharePhone: input.sharePhone === true,
  };
  const result = id ? await updateCustomer(id, values) : await createCustomer(values);
  revalidatePath("/admin");
  revalidatePath("/admin/clientes");
  revalidatePath("/admin/agendamentos");
  revalidatePath("/admin/agenda");
  return result;
}

function revalidateCustomerPages() {
  revalidatePath("/admin");
  revalidatePath("/admin/clientes");
}

export async function getCustomerHistoryAction(id: string) {
  await requireStaff();
  return getCustomerHistoryCounts(id);
}

/** Reversível: a secretária também arquiva e reativa. */
export async function setCustomerArchivedAction(id: string, archived: boolean) {
  await requireStaff();
  const customer = await setCustomerArchived(id, archived);
  revalidateCustomerPages();
  return customer;
}

/** Irreversível: só o administrador, e só ficha sem histórico (conferido em deleteCustomer). */
export async function deleteCustomerAction(id: string): Promise<DeleteCustomerResult> {
  await requireAdmin();
  const result = await deleteCustomer(id);
  if (result.ok) revalidateCustomerPages();
  return result;
}
