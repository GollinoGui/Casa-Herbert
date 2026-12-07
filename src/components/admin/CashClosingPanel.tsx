"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ChevronDown, DoorOpen, LockKeyhole } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { FieldLabel, Textarea } from "@/components/ui/Field";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { EmptyState } from "@/components/admin/EmptyState";
import { useFinanceOptions } from "@/components/admin/FinanceOptionsProvider";
import { closeCashDrawerAction, openCashDrawerAction } from "@/lib/actions/admin/cash-closings";
import {
  CASH_CATEGORY_LABELS,
  type CurrentCashSession,
  type DrawerEntry,
  type MethodTotal,
  type PastCashSession,
} from "@/lib/finance/cash-sessions";
import { formatBRL } from "@/lib/utils/money";
import { formatChipDatePtBR, formatShortDatePtBR, salonDateOf, todayDateStr } from "@/lib/utils/date-format";
import { cn } from "@/lib/utils/cn";
import { reportFailure } from "@/lib/panel/problems";
import type { CashDrawerPreview } from "@/types";

const TIME = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

function when(iso: string) {
  const date = salonDateOf(iso);
  return date === todayDateStr() ? `hoje às ${TIME.format(new Date(iso))}` : `${formatChipDatePtBR(date)} às ${TIME.format(new Date(iso))}`;
}

function signed(cents: number) {
  return cents === 0 ? formatBRL(0) : `${cents > 0 ? "+" : "−"} ${formatBRL(Math.abs(cents))}`;
}

/**
 * Caixa como turno: abre no começo do dia (um clique), fecha no fim conferindo o resumo.
 * Contar a gaveta é opcional: sem contagem, o fechamento grava o esperado (a action calcula).
 * Por baixo continuam open_cash_drawer/close_cash_drawer (0023), que só olham o dinheiro.
 */
export function CashClosingPanel({
  preview,
  current,
  past,
}: {
  preview: CashDrawerPreview;
  current: CurrentCashSession;
  past: PastCashSession[];
}) {
  const [closing, setClosing] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const forgottenSince =
    preview.isOpen && preview.openedAt && salonDateOf(preview.openedAt) < todayDateStr() ? salonDateOf(preview.openedAt) : null;
  const moved = current.entries.length > 0;

  return (
    <div className="space-y-6">
      {forgottenSince ? (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            <span className="block font-medium">O caixa de {formatShortDatePtBR(forgottenSince)} não foi fechado.</span>
            Feche agora: o que foi lançado depois daquela abertura, inclusive hoje, entra neste fechamento. Depois abra o caixa
            de hoje.
          </p>
        </div>
      ) : null}

      <StatusBar preview={preview} automatic={current.opening?.automatic ?? false} moved={moved} onClose={() => setClosing(true)} onOpened={() => setDone(null)} />

      {done ? (
        <p role="status" className="flex items-center gap-2 text-sm text-brand-moss">
          <CheckCircle2 size={16} aria-hidden="true" /> {done}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <CurrentSummary preview={preview} current={current} />
          <Movements current={current} />
        </div>
        <History past={past} />
      </div>

      <CloseModal
        open={closing}
        preview={preview}
        current={current}
        onClose={() => setClosing(false)}
        onDone={(message) => {
          setClosing(false);
          setDone(message);
        }}
      />
    </div>
  );
}

function StatusBar({
  preview,
  automatic,
  moved,
  onClose,
  onOpened,
}: {
  preview: CashDrawerPreview;
  automatic: boolean;
  moved: boolean;
  onClose: () => void;
  onOpened: () => void;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleOpen() {
    setSaving(true);
    setError(null);
    try {
      const result = await openCashDrawerAction({ postDifference: false });
      if (!result.ok) return setError(result.error);
      onOpened();
      router.refresh();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-full",
              preview.isOpen ? "bg-brand-sage/20 text-brand-moss" : "bg-brand-cream text-brand-graphite/70"
            )}
          >
            {preview.isOpen ? <DoorOpen size={20} aria-hidden="true" /> : <LockKeyhole size={20} aria-hidden="true" />}
          </span>
          <div>
            <p className="font-serif text-xl text-brand-forest">{preview.isOpen ? "Caixa aberto" : "Caixa fechado"}</p>
            <p className="text-sm text-brand-graphite/70">
              {preview.isOpen
                ? `Aberto ${when(preview.openedAt!)}${automatic ? ", sozinho, na primeira venda" : ""}`
                : preview.previousAt
                  ? `Fechado ${when(preview.previousAt)}`
                  : "Ainda não foi aberto nenhuma vez."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          {preview.isOpen ? (
            <Button onClick={onClose} data-guia="fechar-caixa">
              Fechar o caixa
            </Button>
          ) : (
            <>
              {moved ? (
                <Button type="button" variant="ghost" onClick={onClose}>
                  Fechar sem ter aberto
                </Button>
              ) : null}
              <Button onClick={handleOpen} disabled={saving} data-guia="abrir-caixa">
                {saving ? "Abrindo..." : "Abrir o caixa"}
              </Button>
            </>
          )}
        </div>
      </div>
      {error ? (
        <p role="alert" className="mt-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          {error}
        </p>
      ) : null}
    </Card>
  );
}

function entryTime(iso: string) {
  const date = salonDateOf(iso);
  return date === todayDateStr() ? TIME.format(new Date(iso)) : `${formatChipDatePtBR(date)} ${TIME.format(new Date(iso))}`;
}

/** Totais por forma; com `entries`, cada linha abre os lançamentos que formam o valor. */
function MethodRows({ totals, entries }: { totals: MethodTotal[]; entries?: DrawerEntry[] }) {
  const fin = useFinanceOptions();
  const [openMethod, setOpenMethod] = useState<string | null>(null);

  return (
    <>
      {totals.map((t) => {
        const amounts = (
          <span className="valor-sensivel tabular-nums">
            {t.inCents ? <span className="text-brand-moss">+ {formatBRL(t.inCents)}</span> : null}
            {t.inCents && t.outCents ? " · " : null}
            {t.outCents ? <span>− {formatBRL(t.outCents)}</span> : null}
          </span>
        );
        if (!entries) {
          return (
            <div key={t.method} className="flex justify-between gap-3">
              <span className="text-brand-graphite/70">{fin.methodLabel(t.method)}</span>
              {amounts}
            </div>
          );
        }

        const expanded = openMethod === t.method;
        const list = expanded ? entries.filter((e) => e.paymentMethod === t.method) : [];
        return (
          <div key={t.method}>
            <button
              type="button"
              onClick={() => setOpenMethod(expanded ? null : t.method)}
              aria-expanded={expanded}
              title="Ver de onde vem esse valor"
              className="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center justify-between gap-3 rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-brand-cream/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-forest"
            >
              <span className="flex items-center gap-1 text-brand-graphite/70">
                <ChevronDown
                  size={14}
                  aria-hidden="true"
                  className={cn("shrink-0 transition-transform", expanded ? "rotate-0" : "-rotate-90")}
                />
                {fin.methodLabel(t.method)}
              </span>
              <span className="underline decoration-dotted underline-offset-4">{amounts}</span>
            </button>
            {expanded ? (
              <ul className="mb-1 ml-5 mt-1 divide-y divide-brand-beige border-l-2 border-brand-beige pl-3">
                {list.map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-3 py-1.5">
                    <div className="min-w-0">
                      <p className="text-brand-graphite">{e.description}</p>
                      <p className="text-xs text-brand-graphite/70">
                        {entryTime(e.createdAt)} · {CASH_CATEGORY_LABELS[e.category] ?? e.category}
                        {e.customerName && !e.description.includes(e.customerName) ? ` · ${e.customerName}` : ""}
                      </p>
                    </div>
                    <span
                      className={cn("valor-sensivel shrink-0 tabular-nums", e.direction === "in" ? "text-brand-moss" : "text-brand-graphite")}
                    >
                      {e.direction === "in" ? "+" : "−"} {formatBRL(e.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

function CurrentSummary({ preview, current }: { preview: CashDrawerPreview; current: CurrentCashSession }) {
  const received = current.totals.reduce((s, t) => s + t.inCents, 0);
  const title = preview.isOpen ? "Neste caixa" : "Desde o último fechamento";

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="mb-4 font-serif text-xl text-brand-forest">{title}</h2>
      {current.totals.length === 0 ? (
        <p className="text-sm text-brand-graphite/70">Nada lançado ainda.</p>
      ) : (
        <div className="space-y-2 text-sm">
          <MethodRows totals={current.totals} entries={current.entries} />
          <div className="flex items-baseline justify-between gap-3 border-t border-brand-beige pt-2">
            <span className="font-medium text-brand-graphite">Total recebido</span>
            <span className="valor-sensivel font-serif text-xl tabular-nums text-brand-forest">{formatBRL(received)}</span>
          </div>
        </div>
      )}

      <div className="mt-5 rounded-xl bg-brand-cream/50 p-4 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-medium text-brand-graphite">Dinheiro que deve ter na gaveta</span>
          <span className="valor-sensivel font-serif text-xl tabular-nums text-brand-forest">{formatBRL(preview.expectedCents)}</span>
        </div>
        <p className="valor-sensivel mt-1 text-xs text-brand-graphite/70">
          {preview.openingCents ? `${formatBRL(preview.openingCents)} que já tinha + ` : ""}
          {formatBRL(preview.cashInCents)} que entrou − {formatBRL(preview.cashOutCents)}{" "}
          que saiu em dinheiro. Pix e cartão não passam pela gaveta.
        </p>
      </div>
    </Card>
  );
}

function Movements({ current }: { current: CurrentCashSession }) {
  const fin = useFinanceOptions();
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="mb-4 font-serif text-xl text-brand-forest">Movimento</h2>
      {current.entries.length === 0 ? (
        <EmptyState compact title="Nenhum lançamento" hint="Vendas, recebimentos e pagamentos aparecem aqui conforme são lançados." />
      ) : (
        <ul className="divide-y divide-brand-beige" data-cascata>
          {current.entries.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="truncate text-brand-graphite">{e.description}</p>
                <p className="text-xs text-brand-graphite/70">
                  {TIME.format(new Date(e.createdAt))} · {CASH_CATEGORY_LABELS[e.category] ?? e.category}
                  {e.paymentMethod ? ` · ${fin.methodLabel(e.paymentMethod)}` : ""}
                </p>
              </div>
              <span
                className={cn("valor-sensivel shrink-0 tabular-nums", e.direction === "in" ? "text-brand-moss" : "text-brand-graphite")}
              >
                {e.direction === "in" ? "+" : "−"} {formatBRL(e.amountCents)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function History({ past }: { past: PastCashSession[] }) {
  const unposted = past.some((s) => s.closing.differenceCents && !s.closing.posted);
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="mb-4 font-serif text-xl text-brand-forest">Caixas fechados</h2>
      {past.length === 0 ? (
        <EmptyState compact title="Nenhum caixa fechado ainda" hint="Cada fechamento fica aqui, com o que entrou em cada forma de pagamento." />
      ) : (
        <ul className="divide-y divide-brand-beige">
          {past.map(({ closing, opening, totals, entries }) => {
            const received = totals.reduce((s, t) => s + t.inCents, 0);
            const diff = closing.differenceCents;
            return (
              <li key={closing.id} className="py-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium text-brand-graphite">
                    {formatChipDatePtBR(closing.closingDate)}
                    <span className="font-normal text-brand-graphite/70">
                      {" "}
                      · {opening ? `aberto ${when(opening.createdAt)}${opening.automatic ? " (na primeira venda)" : ""}, ` : ""}fechado às {TIME.format(new Date(closing.createdAt))}
                    </span>
                  </p>
                  <span className="valor-sensivel font-serif text-lg tabular-nums text-brand-forest">{formatBRL(received)}</span>
                </div>
                {totals.length ? (
                  <div className="mt-1.5 space-y-1 text-xs">
                    <MethodRows totals={totals} entries={entries} />
                  </div>
                ) : null}
                <p className="valor-sensivel mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-brand-graphite/70">
                  <span>Gaveta: {formatBRL(closing.countedCents)}</span>
                  {closing.withdrawnCents ? <span>· {formatBRL(closing.withdrawnCents)} para o banco</span> : null}
                  {diff ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                      {diff > 0 ? "Sobrou" : "Faltou"} {formatBRL(Math.abs(diff))}
                      {!closing.posted ? " *" : ""}
                    </span>
                  ) : null}
                </p>
                {closing.notes ? <p className="mt-1 text-xs italic text-brand-graphite/70">{closing.notes}</p> : null}
              </li>
            );
          })}
        </ul>
      )}
      {unposted ? <p className="mt-3 text-xs text-brand-graphite/70">* diferença que não foi lançada no saldo.</p> : null}
    </Card>
  );
}

function CloseModal({
  open,
  preview,
  current,
  onClose,
  onDone,
}: {
  open: boolean;
  preview: CashDrawerPreview;
  current: CurrentCashSession;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const router = useRouter();
  const [mismatch, setMismatch] = useState(false);
  const [countedCents, setCountedCents] = useState<number | null>(null);
  const [withdrawnCents, setWithdrawnCents] = useState<number | null>(null);
  const [postDifference, setPostDifference] = useState(true);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const expected = preview.openingCents + preview.cashInCents - preview.cashOutCents;
  const difference = mismatch && countedCents != null ? countedCents - expected : null;
  const received = current.totals.reduce((s, t) => s + t.inCents, 0);

  function reset() {
    setMismatch(false);
    setCountedCents(null);
    setWithdrawnCents(null);
    setPostDifference(true);
    setNotes("");
    setError(null);
  }

  async function handleClose() {
    if (mismatch && countedCents == null) return setError("Informe quanto tem na gaveta.");
    const inDrawer = mismatch ? countedCents! : Math.max(0, expected);
    if ((withdrawnCents ?? 0) > inDrawer) return setError("A retirada não pode passar do que tem na gaveta.");
    setSaving(true);
    setError(null);
    try {
      const result = await closeCashDrawerAction({
        countedCents: mismatch ? countedCents! : undefined,
        withdrawnCents: withdrawnCents ?? 0,
        postDifference: mismatch && postDifference,
        notes: notes.trim() || undefined,
      });
      if (!result.ok) return setError(result.error);
      reset();
      onDone(result.differenceCents ? `Caixa fechado com diferença de ${signed(result.differenceCents)}.` : "Caixa fechado.");
      router.refresh();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Fechar o caixa">
      <p className="mb-4 text-sm text-brand-graphite/70">Confira o resumo. Depois de fechado, o que for lançado entra no próximo caixa.</p>

      <div className="space-y-2 rounded-xl bg-brand-cream/50 p-4 text-sm">
        {current.totals.length ? (
          <MethodRows totals={current.totals} entries={current.entries} />
        ) : (
          <p className="text-brand-graphite/70">Nada lançado.</p>
        )}
        <div className="flex justify-between gap-3 border-t border-brand-beige pt-2">
          <span className="font-medium text-brand-graphite">Total recebido</span>
          <span className="valor-sensivel tabular-nums">{formatBRL(received)}</span>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-medium text-brand-graphite">Deve ter na gaveta</span>
          <span className="valor-sensivel font-serif text-xl tabular-nums text-brand-forest">{formatBRL(expected)}</span>
        </div>
      </div>

      <label className="mt-4 flex items-start gap-2 text-sm text-brand-graphite">
        <input
          type="checkbox"
          checked={mismatch}
          onChange={(e) => setMismatch(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-brand-beige"
        />
        <span>
          Contei a gaveta e não bateu
          <span className="block text-xs text-brand-graphite/70">Só marque se conferiu e o valor é outro.</span>
        </span>
      </label>

      {mismatch ? (
        <div className="mt-3 space-y-3">
          <div>
            <FieldLabel htmlFor="cc-counted">Quanto tem na gaveta</FieldLabel>
            <MoneyInput id="cc-counted" value={countedCents} allowEmpty onChange={setCountedCents} />
          </div>
          {difference ? (
            <>
              <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {difference > 0 ? `Sobrou ${formatBRL(difference)}.` : `Faltou ${formatBRL(-difference)}.`}
              </p>
              <label className="flex items-start gap-2 text-sm text-brand-graphite">
                <input
                  type="checkbox"
                  checked={postDifference}
                  onChange={(e) => setPostDifference(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-brand-beige"
                />
                <span>
                  Corrigir o saldo com essa diferença
                  <span className="block text-xs text-brand-graphite/70">
                    Desmarque se ainda vai procurar o motivo (um recebimento esquecido, por exemplo).
                  </span>
                </span>
              </label>
            </>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4">
        <FieldLabel htmlFor="cc-withdrawn">Tirou dinheiro da gaveta para o banco? (opcional)</FieldLabel>
        <MoneyInput id="cc-withdrawn" value={withdrawnCents} allowEmpty onChange={setWithdrawnCents} />
        <p className="mt-1 text-xs text-brand-graphite/70">Não muda o saldo, só o troco que fica para amanhã.</p>
      </div>

      <div className="mt-4">
        <FieldLabel htmlFor="cc-notes">Observação (opcional)</FieldLabel>
        <Textarea id="cc-notes" rows={2} className="!min-h-0" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>

      {error ? (
        <p role="alert" className="mt-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          {error}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button onClick={handleClose} disabled={saving}>
          {saving ? "Fechando..." : "Fechar o caixa"}
        </Button>
      </div>
    </Modal>
  );
}
