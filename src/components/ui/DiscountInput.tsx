"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/Field";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { cn } from "@/lib/utils/cn";
import { discountCentsOf, formatPercent, parsePercent, type Discount } from "@/lib/utils/discount";
import { formatBRL } from "@/lib/utils/money";

const toText = (bps: number) => (bps ? (bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : "");

/** Desconto em R$ ou em %, com a conversão para o outro mostrada embaixo. */
export function DiscountInput({
  id,
  value,
  onChange,
  baseCents,
}: {
  id?: string;
  value: Discount;
  onChange: (d: Discount) => void;
  /** Valor sobre o qual a porcentagem é calculada (subtotal). */
  baseCents: number;
}) {
  const [text, setText] = useState(value.kind === "percent" ? toText(value.bps) : "");

  // Quem chama zera o desconto ao reabrir o modal: o texto acompanha.
  useEffect(() => {
    if (value.kind === "percent" && (parsePercent(text) ?? 0) !== value.bps) setText(toText(value.bps));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const cents = discountCentsOf(value, baseCents);

  function switchTo(kind: Discount["kind"]) {
    if (kind === value.kind) return;
    if (kind === "amount") return onChange({ kind: "amount", cents });
    const bps = baseCents > 0 ? Math.min(10_000, Math.round((cents / baseCents) * 10_000)) : 0;
    setText(toText(bps));
    onChange({ kind: "percent", bps });
  }

  const hint =
    value.kind === "percent"
      ? cents > 0
        ? `${formatBRL(cents)} de desconto`
        : null
      : cents > 0 && baseCents > 0 && cents <= baseCents
        ? `${formatPercent(Math.round((cents / baseCents) * 10_000))} do valor`
        : null;

  return (
    <div>
      <div className="flex gap-2">
        <div role="group" aria-label="Desconto em" className="flex shrink-0 rounded-xl bg-brand-cream/60 p-1">
          {(
            [
              ["amount", "R$"],
              ["percent", "%"],
            ] as const
          ).map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              aria-pressed={value.kind === kind}
              onClick={() => switchTo(kind)}
              className={cn(
                "min-w-10 rounded-lg px-2.5 text-sm font-semibold transition",
                value.kind === kind ? "bg-white text-brand-graphite shadow-sm" : "text-brand-graphite/70 hover:text-brand-graphite"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          {value.kind === "amount" ? (
            <MoneyInput id={id} value={value.cents} onChange={(v) => onChange({ kind: "amount", cents: v ?? 0 })} />
          ) : (
            <div className="relative">
              <Input
                id={id}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                className="pr-9 tabular-nums"
                value={text}
                onChange={(e) => {
                  const typed = e.target.value.replace(/[^\d,.]/g, "");
                  const next = Number(typed.replace(",", ".")) > 100 ? "100" : typed;
                  setText(next);
                  onChange({ kind: "percent", bps: parsePercent(next) ?? 0 });
                }}
              />
              <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-brand-graphite/70">%</span>
            </div>
          )}
        </div>
      </div>
      {hint ? <p className="mt-1 text-xs text-brand-graphite/70">{hint}</p> : null}
    </div>
  );
}
