import type { PaymentMethod } from "@/types";

/** De onde saiu o dinheiro de uma saída (0029). */
export type PaymentSource = "caixa" | "banco" | "cartao_proprio";

export const PAYMENT_SOURCES: { value: PaymentSource; label: string; hint: string }[] = [
  { value: "caixa", label: "Caixa", hint: "Dinheiro da gaveta" },
  { value: "banco", label: "Conta do banco", hint: "Pix, débito ou boleto" },
  { value: "cartao_proprio", label: "Cartão do Herbert", hint: "Crédito: não mexe no caixa do dia" },
];

export const PAYMENT_SOURCE_LABELS: Record<PaymentSource, string> = {
  caixa: "Caixa",
  banco: "Conta do banco",
  cartao_proprio: "Cartão do Herbert",
};

/** Formas que saem do banco. Caixa é sempre dinheiro e o cartão do Herbert é sempre crédito. */
export const BANK_METHODS: PaymentMethod[] = ["pix", "cartao_debito", "outro"];

export function methodForSource(source: PaymentSource, bankMethod: PaymentMethod): PaymentMethod {
  if (source === "caixa") return "dinheiro";
  if (source === "cartao_proprio") return "cartao_credito";
  return BANK_METHODS.includes(bankMethod) ? bankMethod : "pix";
}

/** Mesma regra do pay_payable (0029). */
export function sourceMatchesMethod(source: PaymentSource, method: PaymentMethod): boolean {
  if (source === "caixa") return method === "dinheiro";
  if (source === "cartao_proprio") return method === "cartao_credito";
  return BANK_METHODS.includes(method);
}
