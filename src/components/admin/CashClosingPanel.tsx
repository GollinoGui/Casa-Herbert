"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Banknote, CheckCircle2, DoorOpen, LockKeyhole } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { FieldLabel, Textarea } from "@/components/ui/Field";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { EmptyState } from "@/components/admin/EmptyState";
import { closeCashDrawerAction, openCashDrawerAction } from "@/lib/actions/admin/cash-closings";
import { formatBRL } from "@/lib/utils/money";
import { formatShortDatePtBR, salonDateOf, todayDateStr } from "@/lib/utils/date-format";
import { cn } from "@/lib/utils/cn";
import { reportFailure } from "@/lib/panel/problems";
import type { CashClosing, CashDrawerPreview, CashOpening } from "@/types";

const TIME = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const DATE_TIME = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

function signed(cents: number) {
  return cents === 0 ? formatBRL(0) : `${cents > 0 ? "+" : "−"} ${formatBRL(Math.abs(cents))}`;
}

function DifferenceNote({ difference }: { difference: number }) {
  return (
    <p
      role="status"
      className={cn(
        "mt-4 rounded-xl px-4 py-3 text-sm",
        difference === 0 ? "bg-brand-sage/15 text-brand-moss" : "border border-amber-200 bg-amber-50 text-amber-900"
      )}
    >
      {difference === 0
        ? "Bateu certinho."
        : difference > 0
          ? `Sobrou ${formatBRL(difference)} em relação ao esperado.`
          : `Faltou ${formatBRL(-difference)} em relação ao esperado.`}
    </p>
  );
}

function PostDifferenceCheckbox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mt-3 flex items-start gap-2 text-sm text-brand-graphite">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 rounded border-brand-beige"
      />
      <span>
        Lançar a diferença no saldo como ajuste
        <span className="block text-xs text-brand-graphite/50">
          Desmarque se ainda vai procurar o motivo (um recebimento esquecido, por exemplo).
        </span>
      </span>
    </label>
  );
}

/**
 * Caixa da gaveta (só dinheiro em espécie). Abrir = contar o troco no começo do dia
 * (open_cash_drawer, 0023). Fechar = contar no fim; o esperado parte da abertura em
 * vigor ou, sem ela, do último fechamento (close_cash_drawer, 0017/0023).
 */
export function CashClosingPanel({
  preview,
  closings,
  openings,
}: {
  preview: CashDrawerPreview;
  closings: CashClosing[];
  openings: CashOpening[];
}) {
  const [closingWithoutOpening, setClosingWithoutOpening] = useState(false);
  const showClose = preview.isOpen || closingWithoutOpening;
  const forgottenSince = preview.isOpen && preview.openedAt && salonDateOf(preview.openedAt) < todayDateStr() ? salonDateOf(preview.openedAt) : null;

  return (
    <div className="space-y-6">
      {forgottenSince ? (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            <span className="block font-medium">O caixa de {formatShortDatePtBR(forgottenSince)} não foi fechado.</span>
            Conte a gaveta agora e feche. O dinheiro lançado depois daquela abertura, inclusive o de hoje, entra neste
            fechamento. Depois abra o caixa de hoje normalmente.
          </p>
        </div>
      ) : null}
      <p
        role="status"
        className={cn(
          "flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium",
          preview.isOpen ? "bg-brand-sage/15 text-brand-moss" : "bg-brand-cream/70 text-brand-graphite"
        )}
      >
        {preview.isOpen ? (
          <>
            <DoorOpen size={18} aria-hidden="true" /> Caixa aberto desde {DATE_TIME.format(new Date(preview.openedAt!))}, com{" "}
            <span className="valor-sensivel tabular-nums">{formatBRL(preview.openingCents)}</span> de troco.
          </>
        ) : (
          <>
            <LockKeyhole size={18} aria-hidden="true" /> Caixa fechado
            {preview.previousAt ? ` desde ${DATE_TIME.format(new Date(preview.previousAt))}` : ""}.
          </>
        )}
      </p>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {showClose ? (
          <ClosePanel key={preview.openedAt ?? "sem-abertura"} preview={preview} onCancel={preview.isOpen ? undefined : () => setClosingWithoutOpening(false)} />
        ) : (
          <OpenPanel preview={preview} onCloseWithoutOpening={() => setClosingWithoutOpening(true)} />
        )}
        <History closings={closings} openings={openings} />
      </div>
    </div>
  );
}

function OpenPanel({ preview, onCloseWithoutOpening }: { preview: CashDrawerPreview; onCloseWithoutOpening: () => void }) {
  const router = useRouter();
  const [countedCents, setCountedCents] = useState<number | null>(null);
  const [postDifference, setPostDifference] = useState(true);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const expected = preview.firstClosing ? null : preview.expectedCents;
  const difference = countedCents == null || expected == null ? null : countedCents - expected;
  const movedSince = preview.cashInCents > 0 || preview.cashOutCents > 0;

  async function handleOpen() {
    if (countedCents == null) return setError("Conte o troco da gaveta e informe o valor.");
    setSaving(true);
    setError(null);
    try {
      const result = await openCashDrawerAction({ countedCents, postDifference, notes: notes.trim() || undefined });
      if (!result.ok) return setError(result.error);
      router.refresh();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="mb-1 flex items-center gap-2 font-serif text-xl text-brand-forest">
        <DoorOpen size={20} strokeWidth={1.75} className="text-brand-moss" aria-hidden="true" /> Abrir o caixa
      </h2>
      <p className="mb-5 text-sm text-brand-graphite/60">No começo do dia, conte o troco que está na gaveta.</p>

      {expected != null ? (
        <dl className="space-y-2 rounded-xl bg-brand-cream/50 p-4 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-brand-graphite/70">Ficou no último fechamento</dt>
            <dd className="valor-sensivel tabular-nums">{formatBRL(preview.openingCents)}</dd>
          </div>
          {movedSince ? (
            <div className="flex justify-between gap-3">
              <dt className="text-brand-graphite/70">Dinheiro lançado depois dele</dt>
              <dd className="valor-sensivel tabular-nums">{signed(preview.cashInCents - preview.cashOutCents)}</dd>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between gap-3 border-t border-brand-beige pt-2">
            <dt className="font-medium text-brand-graphite">Deveria ter</dt>
            <dd className="valor-sensivel font-serif text-xl tabular-nums text-brand-forest">{formatBRL(expected)}</dd>
          </div>
        </dl>
      ) : null}

      <div className="mt-5">
        <FieldLabel htmlFor="co-counted">Troco contado na gaveta</FieldLabel>
        <MoneyInput id="co-counted" value={countedCents} allowEmpty onChange={setCountedCents} />
      </div>

      {difference != null ? <DifferenceNote difference={difference} /> : null}
      {difference ? <PostDifferenceCheckbox checked={postDifference} onChange={setPostDifference} /> : null}

      <div className="mt-4">
        <FieldLabel htmlFor="co-notes">Observação (opcional)</FieldLabel>
        <Textarea id="co-notes" rows={2} className="!min-h-0" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>

      {error ? (
          <p role="alert" className="mt-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </p>
        ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={handleOpen} disabled={saving || countedCents == null}>
          {saving ? "Abrindo..." : "Abrir o caixa"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCloseWithoutOpening}>
          Fechar sem ter aberto
        </Button>
      </div>
    </Card>
  );
}

function ClosePanel({ preview, onCancel }: { preview: CashDrawerPreview; onCancel?: () => void }) {
  const router = useRouter();
  const [openingCents, setOpeningCents] = useState<number | null>(preview.firstClosing ? null : preview.openingCents);
  const [countedCents, setCountedCents] = useState<number | null>(null);
  const [withdrawnCents, setWithdrawnCents] = useState<number | null>(null);
  const [postDifference, setPostDifference] = useState(true);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const opening = preview.firstClosing ? openingCents ?? 0 : preview.openingCents;
  const expected = opening + preview.cashInCents - preview.cashOutCents;
  const difference = countedCents == null ? null : countedCents - expected;

  async function handleClose() {
    if (countedCents == null) return setError("Conte a gaveta e informe o valor.");
    if ((withdrawnCents ?? 0) > countedCents) return setError("A retirada não pode passar do que foi contado.");
    setSaving(true);
    setError(null);
    try {
      const result = await closeCashDrawerAction({
        countedCents,
        withdrawnCents: withdrawnCents ?? 0,
        openingCents: preview.firstClosing ? opening : undefined,
        postDifference,
        notes: notes.trim() || undefined,
      });
      if (!result.ok) return setError(result.error);
      setDone(result.differenceCents);
      setCountedCents(null);
      setWithdrawnCents(null);
      setNotes("");
      router.refresh();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSaving(false);
    }
  }

  return (
      <Card className="p-5 sm:p-6">
        <h2 className="mb-1 flex items-center gap-2 font-serif text-xl text-brand-forest">
          <Banknote size={20} strokeWidth={1.75} className="text-brand-moss" aria-hidden="true" /> Fechar o caixa
        </h2>
        <p className="mb-5 text-sm text-brand-graphite/60">
          {preview.isOpen
            ? `Desde a abertura (${DATE_TIME.format(new Date(preview.openedAt!))}).`
            : preview.firstClosing
              ? "Primeiro fechamento: informe o troco que havia na gaveta no começo do dia."
              : `Desde o último fechamento (${DATE_TIME.format(new Date(preview.previousAt!))}).`}
        </p>

        <dl className="space-y-2 rounded-xl bg-brand-cream/50 p-4 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-brand-graphite/70">
              {preview.firstClosing ? "Troco no início do dia" : preview.isOpen ? "Troco da abertura" : "Ficou na gaveta"}
            </dt>
            <dd className="valor-sensivel tabular-nums">
              {preview.firstClosing ? (
                <MoneyInput id="cc-opening" aria-label="Troco no início do dia" className="!w-36 !py-1.5 text-right" value={openingCents} allowEmpty onChange={setOpeningCents} />
              ) : (
                formatBRL(opening)
              )}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-brand-graphite/70">Entrou em dinheiro</dt>
            <dd className="valor-sensivel tabular-nums text-brand-moss">+ {formatBRL(preview.cashInCents)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-brand-graphite/70">Saiu em dinheiro</dt>
            <dd className="valor-sensivel tabular-nums">− {formatBRL(preview.cashOutCents)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 border-t border-brand-beige pt-2">
            <dt className="font-medium text-brand-graphite">Deveria ter</dt>
            <dd className="valor-sensivel font-serif text-xl tabular-nums text-brand-forest">{formatBRL(expected)}</dd>
          </div>
        </dl>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="cc-counted">Contei na gaveta</FieldLabel>
            <MoneyInput id="cc-counted" value={countedCents} allowEmpty onChange={setCountedCents} />
          </div>
          <div>
            <FieldLabel htmlFor="cc-withdrawn">Levei para o banco (opcional)</FieldLabel>
            <MoneyInput id="cc-withdrawn" value={withdrawnCents} allowEmpty onChange={setWithdrawnCents} />
            <p className="mt-1 text-xs text-brand-graphite/50">Não muda o saldo: o dinheiro só troca de lugar.</p>
          </div>
        </div>

        {difference != null ? <DifferenceNote difference={difference} /> : null}
        {difference ? <PostDifferenceCheckbox checked={postDifference} onChange={setPostDifference} /> : null}

        <div className="mt-4">
          <FieldLabel htmlFor="cc-notes">Observação (opcional)</FieldLabel>
          <Textarea id="cc-notes" rows={2} className="!min-h-0" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        {error ? (
          <p role="alert" className="mt-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </p>
        ) : null}
        {done !== null ? (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-brand-moss">
            <CheckCircle2 size={16} aria-hidden="true" /> Caixa fechado{done ? ` com diferença de ${signed(done)}` : ""}.
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={handleClose} disabled={saving || countedCents == null}>
            {saving ? "Fechando..." : "Fechar o caixa"}
          </Button>
          {onCancel ? (
            <Button type="button" variant="ghost" onClick={onCancel}>
              Voltar para abrir o caixa
            </Button>
          ) : null}
        </div>
      </Card>
  );
}

type HistoryItem =
  | { kind: "opening"; at: string; item: CashOpening }
  | { kind: "closing"; at: string; item: CashClosing };

function History({ closings, openings }: { closings: CashClosing[]; openings: CashOpening[] }) {
  const items: HistoryItem[] = [
    ...openings.map((o) => ({ kind: "opening" as const, at: o.createdAt, item: o })),
    ...closings.map((c) => ({ kind: "closing" as const, at: c.createdAt, item: c })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const unposted =
    closings.some((c) => c.differenceCents && !c.posted) || openings.some((o) => o.differenceCents && !o.posted);

  return (

      <Card className="p-5 sm:p-6">
        <h2 className="mb-4 font-serif text-xl text-brand-forest">Aberturas e fechamentos</h2>
        {items.length === 0 ? (
          <EmptyState compact title="Nada registrado ainda" hint="Abra o caixa no começo do dia e feche no fim para conferir a gaveta." />
        ) : (
          <ul className="divide-y divide-brand-beige">
            {items.map(({ kind, item }) => {
              const diff = item.differenceCents;
              return (
                <li key={`${kind}-${item.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-brand-graphite">
                      {kind === "opening" ? "Abertura" : "Fechamento"} ·{" "}
                      {formatShortDatePtBR(kind === "opening" ? (item as CashOpening).openingDate : (item as CashClosing).closingDate)} ·{" "}
                      {TIME.format(new Date(item.createdAt))}
                    </p>
                    <p className="valor-sensivel text-xs text-brand-graphite/60">
                      {kind === "opening"
                        ? (item as CashOpening).expectedCents == null
                          ? `Troco ${formatBRL(item.countedCents)}`
                          : `Esperado ${formatBRL((item as CashOpening).expectedCents!)} · contado ${formatBRL(item.countedCents)}`
                        : `Esperado ${formatBRL((item as CashClosing).expectedCents)} · contado ${formatBRL(item.countedCents)}${
                            (item as CashClosing).withdrawnCents
                              ? ` · ${formatBRL((item as CashClosing).withdrawnCents)} para o banco`
                              : ""
                          }`}
                    </p>
                    {item.notes ? <p className="text-xs italic text-brand-graphite/60">{item.notes}</p> : null}
                  </div>
                  {diff != null ? (
                    <span
                      className={cn(
                        "valor-sensivel shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                        diff === 0 ? "bg-brand-sage/20 text-brand-moss" : "bg-amber-100 text-amber-900"
                      )}
                      title={diff && !item.posted ? "Diferença não lançada no saldo" : undefined}
                    >
                      {diff === 0 ? "Bateu" : signed(diff)}
                      {diff && !item.posted ? " *" : ""}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {unposted ? <p className="mt-3 text-xs text-brand-graphite/50">* diferença que não foi lançada no saldo.</p> : null}
      </Card>
  );
}
