import type { Customer } from "@/types";
import { canonicalPhone } from "@/lib/utils/phone";
import { bestScore, rankBySearch } from "@/lib/utils/search";

/** Nota da busca por nome, e-mail ou telefone (qualquer formato, com ou sem 55). null = não combina. */
export function customerSearchScore(customer: Customer, query: string): number | null {
  const byText = bestScore(query, customer.fullName, customer.email);
  if (byText != null) return byText;
  const digits = query.replace(/\D/g, "");
  // Só telefone quando o que foi digitado é número: "maria 2" não deve cair aqui.
  if (digits.length >= 3 && !/[a-z]/i.test(query) && customer.normalizedPhone.includes(canonicalPhone(digits))) {
    return 50;
  }
  return null;
}

export function matchesCustomerSearch(customer: Customer, query: string): boolean {
  return customerSearchScore(customer, query) != null;
}

/** Clientes que combinam, do mais parecido para o menos. */
export function searchCustomers(customers: Customer[], query: string, limit?: number): Customer[] {
  return rankBySearch(customers, query, customerSearchScore, limit);
}
