/**
 * Desconto digitado em reais ou em porcentagem. Para o servidor sempre vai em
 * centavos (`discountCentsOf`); a porcentagem só existe na tela e acompanha o
 * subtotal quando a pessoa mexe nos itens.
 */
export type Discount = { kind: "amount"; cents: number } | { kind: "percent"; bps: number };

export const NO_DISCOUNT: Discount = { kind: "amount", cents: 0 };

export const amountDiscount = (cents: number): Discount => ({ kind: "amount", cents });

export function discountCentsOf(d: Discount, baseCents: number): number {
  if (d.kind === "amount") return d.cents;
  return Math.round((Math.max(0, baseCents) * d.bps) / 10_000);
}

/** 1250 → "12,5%". */
export function formatPercent(bps: number): string {
  return `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

/** "12,5" / "12.5" / "10%" → 1250; null se não for número. Limita a 0–100%. */
export function parsePercent(text: string): number | null {
  const cleaned = text.replace(/[^\d,.]/g, "").replace(",", ".");
  if (!cleaned) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  return Math.min(10_000, Math.max(0, Math.round(value * 100)));
}
