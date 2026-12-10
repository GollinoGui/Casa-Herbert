"use client";

import { reportFailure } from "@/lib/panel/problems";
import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Select, FieldLabel } from "@/components/ui/Field";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { ReceiptButton } from "@/components/admin/ReceiptButton";
import { OpenSalesPicker } from "@/components/admin/OpenSalesPicker";
import { listOpenSalesAction, receiveSalePaymentAction, receiveSalesPaymentAction } from "@/lib/actions/admin/sales";
import { useFinanceOptions } from "@/components/admin/FinanceOptionsProvider";
import { CardFeeNotice, InstallmentsSelect } from "@/components/admin/CardFeeFields";
import { openAmount } from "@/lib/finance/charge";
import { formatBRL } from "@/lib/utils/money";
import { todayDateStr } from "@/lib/utils/date-format";
import type { PaymentMethod, Sale } from "@/types";

interface ReceivePaymentModalProps {
  sale: Sale | null;
  /** Outras contas do mesmo cliente que já abrem marcadas ("Receber tudo"). */
  together?: Sale[];
  onClose: () => void;
  onCompleted: () => void;
}

export function ReceivePaymentModal({ sale, together, onClose, onCompleted }: ReceivePaymentModalProps) {
  const fin = useFinanceOptions();
  const [amount, setAmount] = useState<number | null>(null);
  const [others, setOthers] = useState<Sale[]>([]);
  const [otherIds, setOtherIds] = useState<string[]>([]);
  const [receiptCents, setReceiptCents] = useState<number | null>(null);
  const [method, setMethod] = useState<PaymentMethod>(() => fin.pickMethod());
  const [installments, setInstallments] = useState(1);
  const [date, setDate] = useState(todayDateStr());
  const [txid, setTxid] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!sale) return;
    setAmount(openAmount(sale) + (together ?? []).reduce((sum, s) => sum + openAmount(s), 0));
    setOthers(together ?? []);
    setOtherIds((together ?? []).map((s) => s.id));
    setReceiptCents(null);
    setMethod(fin.pickMethod());
    setInstallments(1);
    setDate(todayDateStr());
    setTxid(null);
    setNote(null);
    setError(null);
    if (!sale.customerId) return;
    let alive = true;
    listOpenSalesAction(sale.customerId).then((list) => alive && setOthers(list.filter((s) => s.id !== sale.id)));
    return () => {
      alive = false;
    };
  }, [sale, together, fin]);

  const selected = sale ? [sale, ...others.filter((s) => otherIds.includes(s.id))] : [];
  const remaining = selected.reduce((sum, s) => sum + openAmount(s), 0);

  function chooseOthers(ids: string[]) {
    if (!sale) return;
    setOtherIds(ids);
    const total = openAmount(sale) + others.filter((s) => ids.includes(s.id)).reduce((sum, s) => sum + openAmount(s), 0);
    setAmount(receiptCents ? Math.min(receiptCents, total) : total);
    setNote(null);
  }

  async function handleSubmit() {
    if (!sale || !amount) return setError("Informe o valor recebido.");
    setSubmitting(true);
    try {
      setError(null);
      const payment = {
        amountCents: amount,
        method,
        date,
        receiptTxid: txid,
        installments: method === "cartao_credito" ? installments : null,
      };
      const result =
        selected.length > 1
          ? await receiveSalesPaymentAction({ ...payment, saleIds: selected.map((s) => s.id) })
          : await receiveSalePaymentAction({ ...payment, saleId: sale.id });
      if (!result.ok) return setError(result.error);
      onCompleted();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={!!sale} onClose={onClose} title="Receber pagamento">
      {sale ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-brand-beige bg-brand-cream/40 p-4 text-sm">
            <p className="font-medium text-brand-graphite">{sale.customer?.fullName ?? "Venda sem cliente"}</p>
            <p className="text-brand-graphite/70">{sale.items.map((i) => i.description).join(", ")}</p>
            <p className="mt-2 text-brand-graphite/70">
              Falta receber <strong className="tabular-nums text-brand-graphite">{formatBRL(openAmount(sale))}</strong>
              {sale.paidCents > 0 ? ` (já pagou ${formatBRL(sale.paidCents)})` : ""}
            </p>
          </div>

          <OpenSalesPicker
            sales={others}
            selectedIds={otherIds}
            onChange={chooseOthers}
            label="Também está em aberto. Marque para receber junto:"
          />
          {selected.length > 1 ? (
            <p role="status" className="flex items-baseline justify-between gap-3 text-sm text-brand-graphite">
              <span>Total das {selected.length} contas</span>
              <strong className="text-lg tabular-nums">{formatBRL(remaining)}</strong>
            </p>
          ) : null}

          <ReceiptButton
            onRead={({ data }) => {
              setReceiptCents(data.amountCents);
              if (data.amountCents) setAmount(Math.min(data.amountCents, remaining));
              setMethod(data.method);
              setTxid(data.transactionId);
              if (data.date) setDate(data.date);
              setNote(
                data.amountCents && data.amountCents > remaining
                  ? `O comprovante é de ${formatBRL(data.amountCents)}, mais do que falta. Lancei só ${formatBRL(remaining)}.`
                  : `Comprovante lido${data.payerName ? ` — ${data.payerName}` : ""}. Confira os campos.`
              );
            }}
          />
          {note ? <p className="text-sm text-brand-moss">{note}</p> : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <FieldLabel htmlFor="rp-amount">Valor</FieldLabel>
              <MoneyInput id="rp-amount" value={amount} allowEmpty onChange={setAmount} />
            </div>
            <div>
              <FieldLabel htmlFor="rp-method">Forma</FieldLabel>
              <Select id="rp-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {fin.methodChoices(method).map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <FieldLabel htmlFor="rp-date">Data</FieldLabel>
              <Input id="rp-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <InstallmentsSelect id="rp-installments" method={method} installments={installments} onChange={setInstallments} />
          {amount ? <CardFeeNotice method={method} installments={installments} amountCents={amount} /> : null}
          {amount != null && amount < remaining && amount > 0 ? (
            <p className="text-xs text-brand-graphite/70">Pagamento parcial: continuam em aberto {formatBRL(remaining - amount)}.{selected.length > 1 ? " O valor quita primeiro a conta mais antiga." : ""}</p>
          ) : null}

          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button onClick={handleSubmit} disabled={submitting}>
              {submitting ? "Salvando..." : "Confirmar recebimento"}
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
