"use client";

import { reportFailure } from "@/lib/panel/problems";
import { useEffect, useState } from "react";
import { Undo2, Wallet, Plus } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { FieldLabel, Input, Select } from "@/components/ui/Field";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { useFinanceOptions } from "@/components/admin/FinanceOptionsProvider";
import { adjustCustomerCreditAction, listCustomerCreditsAction } from "@/lib/actions/admin/customer-credits";
import { formatBRL } from "@/lib/utils/money";
import { formatShortDatePtBR, salonDateOf } from "@/lib/utils/date-format";
import { cn } from "@/lib/utils/cn";
import type { CustomerCreditEntry, PaymentMethod } from "@/types";

/** Saldo que o cliente deixou no salão (troco sem troco, dinheiro adiantado). Só administrador. */
export function CustomerCreditCard({ customerId, refreshKey }: { customerId: string; refreshKey?: unknown }) {
  const [balance, setBalance] = useState(0);
  const [entries, setEntries] = useState<CustomerCreditEntry[]>([]);
  const [adjusting, setAdjusting] = useState<"in" | "out" | null>(null);

  function load() {
    listCustomerCreditsAction(customerId).then((r) => {
      setBalance(r.balanceCents);
      setEntries(r.entries);
    });
  }

  useEffect(() => {
    setBalance(0);
    setEntries([]);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, refreshKey]);

  return (
    <Card className="p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-serif text-lg text-brand-forest">
          <Wallet size={18} strokeWidth={1.75} className="text-brand-moss" aria-hidden="true" /> Saldo do cliente
        </h3>
        <div className="flex flex-wrap gap-2">
          {balance > 0 ? (
            <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => setAdjusting("out")}>
              <Undo2 size={14} /> Devolver
            </Button>
          ) : null}
          <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => setAdjusting("in")}>
            <Plus size={14} /> Guardar saldo
          </Button>
        </div>
      </div>

      <p className="text-sm text-brand-graphite/70">
        {balance > 0 ? (
          <>
            Guardado: <strong className="font-serif text-xl tabular-nums text-brand-forest">{formatBRL(balance)}</strong>
            <span className="block text-xs text-brand-graphite/70">Na próxima venda, marque “Usar o saldo do cliente”.</span>
          </>
        ) : (
          "Sem saldo guardado. O troco que ficar sem devolver na hora da venda aparece aqui."
        )}
      </p>

      {entries.length > 0 ? (
        <ul className="mt-3 divide-y divide-brand-beige/70 text-sm">
          {entries.slice(0, 10).map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-brand-graphite">{e.description}</p>
                <p className="text-xs text-brand-graphite/70">{formatShortDatePtBR(salonDateOf(e.createdAt))}</p>
              </div>
              <span className={cn("shrink-0 font-medium tabular-nums", e.amountCents > 0 ? "text-brand-moss" : "text-brand-graphite/70")}>
                {e.amountCents > 0 ? "+ " : "− "}
                {formatBRL(Math.abs(e.amountCents))}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <AdjustCreditModal
        customerId={customerId}
        direction={adjusting}
        balanceCents={balance}
        onClose={() => setAdjusting(null)}
        onDone={() => {
          setAdjusting(null);
          load();
        }}
      />
    </Card>
  );
}

function AdjustCreditModal({
  customerId,
  direction,
  balanceCents,
  onClose,
  onDone,
}: {
  customerId: string;
  direction: "in" | "out" | null;
  balanceCents: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const fin = useFinanceOptions();
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("dinheiro");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!direction) return;
    setAmount(direction === "out" ? balanceCents : null);
    setMethod(fin.pickMethod("dinheiro"));
    setNotes("");
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [direction]);

  async function submit() {
    setError(null);
    if (!direction) return;
    if (!amount || amount <= 0) return setError("Informe o valor.");
    if (direction === "out" && amount > balanceCents) return setError(`O saldo é de ${formatBRL(balanceCents)}.`);
    setSaving(true);
    try {
      const result = await adjustCustomerCreditAction({ customerId, direction, amountCents: amount, method, notes: notes || null });
      if (!result.ok) return setError(result.error);
      onDone();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={!!direction} onClose={onClose} title={direction === "out" ? "Devolver saldo" : "Guardar saldo"}>
      <div className="space-y-4">
        <p className="text-sm text-brand-graphite/70">
          {direction === "out"
            ? "O valor sai do caixa e do saldo do cliente."
            : "Para dinheiro que o cliente deixou fora de uma venda. Entra no caixa e fica guardado no nome dele. Troco de venda se guarda na própria venda."}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="credit-amount">Valor</FieldLabel>
            <MoneyInput id="credit-amount" value={amount} allowEmpty onChange={setAmount} />
          </div>
          <div>
            <FieldLabel htmlFor="credit-method">{direction === "out" ? "Devolvido em" : "Recebido em"}</FieldLabel>
            <Select id="credit-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {fin.methodChoices(method).map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div>
          <FieldLabel htmlFor="credit-notes">Observação (opcional)</FieldLabel>
          <Input id="credit-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" onClick={submit} disabled={saving}>
            {saving ? "Salvando..." : direction === "out" ? "Devolver" : "Guardar"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
