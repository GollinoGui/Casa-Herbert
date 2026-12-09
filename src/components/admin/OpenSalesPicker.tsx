"use client";

import { openAmount } from "@/lib/finance/charge";
import { formatBRL } from "@/lib/utils/money";
import { formatShortDatePtBR } from "@/lib/utils/date-format";
import type { Sale } from "@/types";

/** Outras contas em aberto do mesmo cliente, para pagar tudo de uma vez. */
export function OpenSalesPicker({
  sales,
  selectedIds,
  onChange,
  label,
}: {
  sales: Sale[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  label: string;
}) {
  if (sales.length === 0) return null;
  return (
    <fieldset className="rounded-xl border border-brand-gold/50 bg-brand-gold/10 p-3">
      <legend className="sr-only">{label}</legend>
      <p className="px-1 text-sm font-medium text-brand-graphite" aria-hidden="true">
        {label}
      </p>
      <ul className="mt-1">
        {sales.map((sale) => (
          <li key={sale.id}>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg px-1 py-2 text-sm text-brand-graphite">
              <input
                type="checkbox"
                checked={selectedIds.includes(sale.id)}
                onChange={(e) => onChange(e.target.checked ? [...selectedIds, sale.id] : selectedIds.filter((id) => id !== sale.id))}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-brand-beige accent-brand-forest"
              />
              <span className="min-w-0 flex-1">
                {sale.items.map((i) => `${i.description}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ")}
                <span className="block text-xs text-brand-graphite/70">
                  {formatShortDatePtBR(sale.saleDate)}
                  {sale.paidCents > 0 ? ` · já pagou ${formatBRL(sale.paidCents)}` : ""}
                </span>
              </span>
              <span className="shrink-0 font-medium tabular-nums">{formatBRL(openAmount(sale))}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
