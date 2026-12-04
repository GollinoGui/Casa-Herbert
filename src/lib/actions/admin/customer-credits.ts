"use server";

import { requireAdmin } from "@/lib/auth/require-admin";
import { revalidatePath } from "next/cache";
import {
  adjustCustomerCredit,
  getCustomerCreditBalance,
  listCustomerCredits,
  type AdjustCustomerCreditInput,
} from "@/lib/data/customer-credits";
import { isPaymentMethodEnabled } from "@/lib/data/finance-options";

export async function getCustomerCreditBalanceAction(customerId: string) {
  await requireAdmin();
  return getCustomerCreditBalance(customerId);
}

export async function listCustomerCreditsAction(customerId: string) {
  await requireAdmin();
  const [balanceCents, entries] = await Promise.all([getCustomerCreditBalance(customerId), listCustomerCredits(customerId)]);
  return { balanceCents, entries };
}

export async function adjustCustomerCreditAction(input: AdjustCustomerCreditInput) {
  await requireAdmin();
  if (!(await isPaymentMethodEnabled(input.method))) {
    return { ok: false as const, error: "Esta forma de pagamento está desligada em Configurações. Escolha outra." };
  }
  const result = await adjustCustomerCredit(input);
  if (result.ok) {
    revalidatePath("/admin/clientes");
    revalidatePath("/admin/financeiro");
    revalidatePath("/admin");
  }
  return result;
}
