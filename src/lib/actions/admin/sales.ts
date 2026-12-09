"use server";

import { requireAdmin } from "@/lib/auth/require-admin";
import { revalidatePath } from "next/cache";
import {
  cancelSale,
  listCustomerPayments,
  listOpenSales,
  listSales,
  receiveSalePayment,
  receiveSalesPayment,
  registerSale,
  type RegisterSaleInput,
  type SaleFilters,
} from "@/lib/data/sales";
import { isPaymentMethodEnabled } from "@/lib/data/finance-options";
import type { PaymentMethod } from "@/types";

const METHOD_OFF = "Esta forma de pagamento está desligada em Configurações. Escolha outra.";

function revalidateMoneyPaths() {
  for (const path of [
    "/admin",
    "/admin/agenda",
    "/admin/agendamentos",
    "/admin/clientes",
    "/admin/vendas",
    "/admin/servicos",
    "/admin/estoque",
    "/admin/financeiro",
    "/admin/contas-a-receber",
    "/admin/relatorios",
  ]) {
    revalidatePath(path);
  }
}

export async function registerSaleAction(input: RegisterSaleInput) {
  await requireAdmin();
  const receives = !!input.payment?.amountCents || !!input.openSales?.saleIds.length;
  if (input.payment && receives && !(await isPaymentMethodEnabled(input.payment.method))) return { ok: false as const, error: METHOD_OFF };
  const result = await registerSale(input);
  if (result.ok) revalidateMoneyPaths();
  return result;
}

export async function receiveSalePaymentAction(input: {
  saleId: string;
  amountCents: number;
  method: PaymentMethod;
  date: string;
  receiptTxid?: string | null;
  installments?: number | null;
}) {
  await requireAdmin();
  if (!(await isPaymentMethodEnabled(input.method))) return { ok: false as const, error: METHOD_OFF };
  const result = await receiveSalePayment(input);
  if (result.ok) revalidateMoneyPaths();
  return result;
}

export async function receiveSalesPaymentAction(input: {
  saleIds: string[];
  amountCents: number;
  method: PaymentMethod;
  date: string;
  receiptTxid?: string | null;
  installments?: number | null;
}) {
  await requireAdmin();
  if (!(await isPaymentMethodEnabled(input.method))) return { ok: false as const, error: METHOD_OFF };
  const result = await receiveSalesPayment(input);
  if (result.ok) revalidateMoneyPaths();
  return result;
}

export async function cancelSaleAction(saleId: string, reason?: string) {
  await requireAdmin();
  const result = await cancelSale(saleId, reason);
  if (result.ok) revalidateMoneyPaths();
  return result;
}

export async function listSalesAction(filters?: SaleFilters) {
  await requireAdmin();
  return listSales(filters);
}

/** A parte de dinheiro da comanda do cliente: vendas e os pagamentos de cada uma. */
export async function getCustomerTabAction(customerId: string) {
  await requireAdmin();
  const [sales, payments] = await Promise.all([listSales({ customerId }), listCustomerPayments(customerId)]);
  return { sales, payments };
}

export async function listOpenSalesAction(customerId?: string) {
  await requireAdmin();
  return listOpenSales(customerId);
}
