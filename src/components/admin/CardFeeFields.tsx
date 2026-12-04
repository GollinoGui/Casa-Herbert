"use client";

import { useEffect } from "react";
import { FieldLabel, Select } from "@/components/ui/Field";
import { useFinanceOptions } from "@/components/admin/FinanceOptionsProvider";
import { feeBpsFor, feeCents, maxInstallments } from "@/lib/finance/options";
import { formatBRL } from "@/lib/utils/money";
import type { PaymentMethod } from "@/types";

const percent = (bps: number) => `${(bps / 100).toFixed(2).replace(".", ",")}%`;

/**
 * Parcelas do crédito e aviso da taxa da maquininha que o banco lança junto
 * (fn_cash_entries_card_fee, 0030). Só mostra o seletor se houver taxa de
 * parcelado cadastrada; volta para à vista ao trocar para uma forma sem parcela.
 */
export function InstallmentsSelect({
  id,
  method,
  installments,
  onChange,
}: {
  id: string;
  method: PaymentMethod;
  installments: number;
  onChange: (n: number) => void;
}) {
  const fin = useFinanceOptions();
  const option = fin.methodOption(method);
  const max = maxInstallments(option);
  useEffect(() => {
    if (installments > max) onChange(1);
  }, [installments, max, onChange]);
  if (max <= 1) return null;
  return (
    <div>
      <FieldLabel htmlFor={id}>Parcelas</FieldLabel>
      <Select id={id} value={installments} onChange={(e) => onChange(Number(e.target.value))}>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {n === 1 ? "À vista" : `${n}x`} · taxa {percent(feeBpsFor(option, n))}
          </option>
        ))}
      </Select>
    </div>
  );
}

export function CardFeeNotice({ method, installments, amountCents }: { method: PaymentMethod; installments: number; amountCents: number }) {
  const fin = useFinanceOptions();
  const option = fin.methodOption(method);
  const bps = feeBpsFor(option, installments);
  const fee = feeCents(amountCents, bps);
  if (fee <= 0) return null;
  const how = method === "cartao_credito" ? (installments > 1 ? ` ${installments}x` : " à vista") : "";
  return (
    <p role="status" className="rounded-xl bg-brand-cream/60 p-3 text-sm text-brand-graphite">
      Taxa da maquininha ({fin.methodLabel(method)}
      {how} · {percent(bps)}): <strong className="tabular-nums">− {formatBRL(fee)}</strong>. Entra líquido{" "}
      <strong className="tabular-nums">{formatBRL(amountCents - fee)}</strong>
      <span className="block text-xs text-brand-graphite/60">
        A taxa é lançada sozinha no extrato como saída do banco, com o nome da venda.
      </span>
    </p>
  );
}
