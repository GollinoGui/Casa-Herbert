"use client";

import { reportFailure } from "@/lib/panel/problems";
import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Plus, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { FieldLabel, Input, Select } from "@/components/ui/Field";
import {
  checkPackageSessionSlotsAction,
  recordPastPackageSessionAction,
  schedulePackageSessionsAction,
} from "@/lib/actions/admin/packages";
import { listProfessionalsAction } from "@/lib/actions/admin/appointments";
import { addDaysToDateStr, formatShortDatePtBR, formatWeekdayPtBR, nowTimeStr, todayDateStr } from "@/lib/utils/date-format";
import { cn } from "@/lib/utils/cn";
import type { CustomerPackage, Professional } from "@/types";

interface Issue {
  message: string;
  /** Horários livres do mesmo dia; vazio quando o problema é a data. */
  freeTimes: string[];
}

const DEFAULT_TIME = "10:00";

const FREQUENCIES = [
  { days: 7, label: "Toda semana" },
  { days: 14, label: "A cada 2 semanas" },
  { days: 21, label: "A cada 3 semanas" },
  { days: 28, label: "A cada 4 semanas" },
] as const;

interface Row {
  key: number;
  date: string;
  startTime: string;
}

export function freeSessions(pkg: CustomerPackage) {
  return Math.max(pkg.sessionsTotal - pkg.sessionsUsed - pkg.sessionsScheduled, 0);
}

/**
 * Agenda as sessões do pacote de uma vez: primeira data, horário e frequência geram a
 * lista; cada data é conferida na agenda antes de gravar, e a que não couber pode ser
 * trocada ali mesmo. Grava tudo ou nada.
 */
export function PackageSessionsForm({
  pkg,
  initialDate,
  initialTime,
  count,
  onDone,
  onSkip,
  skipLabel = "Cancelar",
}: {
  pkg: CustomerPackage;
  initialDate?: string;
  initialTime?: string;
  /** Quantas sessões sugerir (padrão: todas as livres). */
  count?: number;
  onDone: () => void;
  onSkip: () => void;
  skipLabel?: string;
}) {
  const free = freeSessions(pkg);
  // Sugerir hoje num horário que já passou só gera recusa: aí a sugestão vai para amanhã.
  const [firstDate, setFirstDate] = useState(
    () => initialDate ?? (nowTimeStr() < (initialTime ?? DEFAULT_TIME) ? todayDateStr() : addDaysToDateStr(todayDateStr(), 1))
  );
  const [time, setTime] = useState(initialTime ?? DEFAULT_TIME);
  const [every, setEvery] = useState(7);
  const [howMany, setHowMany] = useState(String(Math.min(count ?? free, free)));
  const [rows, setRows] = useState<Row[]>([]);
    // Por linha: Issue = recusada, null = livre, "unchecked" = mudou depois da conferência.
  const [problems, setProblems] = useState<(Issue | null | "unchecked")[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = Math.min(Math.max(Number(howMany) || 0, 0), free);

  useEffect(() => {
    setRows(
      Array.from({ length: n }, (_, i) => ({ key: i, date: addDaysToDateStr(firstDate, i * every), startTime: time }))
    );
    setProblems(null);
    setError(null);
  }, [firstDate, time, every, n]);

  const ready = useMemo(() => problems !== null && problems.every((p) => p === null) && rows.length > 0, [problems, rows]);

  /** Trocar uma linha só desfaz a conferência dela: as sugestões das outras continuam na tela. */
  function updateRow(key: number, patch: Partial<Row>) {
    const index = rows.findIndex((r) => r.key === key);
    setRows((current) => current.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setProblems((current) => current && current.map((p, i) => (i === index ? "unchecked" : p)));
    setError(null);
  }

  function resetChecks() {
    setProblems(null);
    setError(null);
  }

  async function check(list = rows) {
    if (!list.length) return null;
    setChecking(true);
    try {
      setError(null);
      const result = await checkPackageSessionSlotsAction(pkg.id, list.map(({ date, startTime }) => ({ date, startTime })));
      if (!result.ok) {
        setError(result.error);
        return null;
      }
      const found = result.problems.map((p, i): Issue | null =>
        p
          ? { message: p.message, freeTimes: p.freeTimes }
          : pkg.expiresOn && list[i].date > pkg.expiresOn
            ? { message: `Passa da validade do pacote (vale até ${formatShortDatePtBR(pkg.expiresOn)}).`, freeTimes: [] }
            : null
      );
      setProblems(found);
      return found;
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setChecking(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      setError(null);
      const result = await schedulePackageSessionsAction(pkg.id, rows.map(({ date, startTime }) => ({ date, startTime })));
      if (!result.ok) {
        if (result.error === "SLOT_NO_LONGER_AVAILABLE") {
          setError("Algum horário foi ocupado agora há pouco. Confira as datas de novo.");
          check();
          return;
        }
        setError(result.error);
        return;
      }
      onDone();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSaving(false);
    }
  }

  if (free === 0) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-brand-graphite/70">Todas as sessões deste pacote já estão feitas ou agendadas.</p>
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onSkip}>
            Fechar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-brand-graphite/70">
        <strong className="text-brand-graphite">{pkg.name}</strong> · {free} de {pkg.sessionsTotal} sessões para agendar
        {pkg.expiresOn ? ` · vale até ${formatShortDatePtBR(pkg.expiresOn)}` : ""}
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor="ps-first">Primeira sessão</FieldLabel>
          <Input id="ps-first" type="date" min={todayDateStr()} value={firstDate} onChange={(e) => setFirstDate(e.target.value)} />
          {firstDate ? <p className="mt-1 text-xs capitalize text-brand-graphite/70">{formatWeekdayPtBR(firstDate)}</p> : null}
        </div>
        <div>
          <FieldLabel htmlFor="ps-time">Horário</FieldLabel>
          <Input id="ps-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <div>
          <FieldLabel htmlFor="ps-every">Frequência</FieldLabel>
          <Select id="ps-every" value={every} onChange={(e) => setEvery(Number(e.target.value))} disabled={n <= 1}>
            {FREQUENCIES.map((f) => (
              <option key={f.days} value={f.days}>
                {f.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <FieldLabel htmlFor="ps-count">Quantas sessões agendar</FieldLabel>
          <Input id="ps-count" type="number" min={1} max={free} value={howMany} onChange={(e) => setHowMany(e.target.value)} />
        </div>
      </div>

      {rows.length ? (
        <div>
          <p className="mb-2 text-sm font-medium text-brand-graphite">Datas</p>
          <ol className="space-y-2">
            {rows.map((row, i) => {
              const state = problems?.[i];
              const problem = state && state !== "unchecked" ? state : null;
              const checkedFree = state === null;
              return (
                <li
                  key={row.key}
                  className={cn(
                    "rounded-xl border p-2.5",
                    problem ? "border-red-300 bg-red-50/60" : checkedFree ? "border-brand-sage/50 bg-brand-sage/10" : "border-brand-beige"
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-6 text-center text-xs font-semibold tabular-nums text-brand-graphite/70">{i + 1}</span>
                    <Input
                      type="date"
                      aria-label={`Data da sessão ${i + 1}`}
                      className="!w-auto flex-1"
                      value={row.date}
                      onChange={(e) => updateRow(row.key, { date: e.target.value })}
                    />
                    <Input
                      type="time"
                      aria-label={`Horário da sessão ${i + 1}`}
                      className="!w-28"
                      value={row.startTime}
                      onChange={(e) => updateRow(row.key, { startTime: e.target.value })}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setRows((current) => current.filter((r) => r.key !== row.key));
                        resetChecks();
                      }}
                      className="rounded-lg p-2 text-brand-graphite/70 hover:bg-brand-cream hover:text-brand-graphite"
                      aria-label={`Tirar a sessão ${i + 1}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <p className="mt-1 pl-8 text-xs">
                    <span className="capitalize text-brand-graphite/70">{row.date ? formatWeekdayPtBR(row.date) : ""}</span>
                    {checkedFree ? (
                      <span className="ml-2 inline-flex items-center gap-1 font-medium text-brand-moss">
                        <CheckCircle2 size={12} aria-hidden="true" /> Livre
                      </span>
                    ) : null}
                  </p>
                  {problem ? (
                    <div className="mt-1 pl-8 text-xs">
                      <p className="flex items-start gap-1 font-medium text-red-700">
                        <AlertCircle size={12} aria-hidden="true" className="mt-0.5 shrink-0" /> {problem.message}
                      </p>
                      {problem.freeTimes.length ? (
                        <div className="mt-1.5">
                          <p className="text-brand-graphite/70">Livres nesse dia (clique para usar):</p>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {problem.freeTimes.map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => updateRow(row.key, { startTime: t })}
                                className="rounded-lg border border-brand-beige bg-white px-2 py-1 font-medium tabular-nums text-brand-graphite hover:border-brand-moss"
                              >
                                {t}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="mt-1 text-brand-graphite/70">Troque a data dessa sessão.</p>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {rows.length < free ? (
            <button
              type="button"
              onClick={() => {
                const last = rows[rows.length - 1];
                resetChecks();
                setRows((current) => [
                  ...current,
                  {
                    key: Math.max(-1, ...current.map((r) => r.key)) + 1,
                    date: last ? addDaysToDateStr(last.date, every) : firstDate,
                    startTime: last?.startTime ?? time,
                  },
                ]);
              }}
              className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-brand-moss hover:underline"
            >
              <Plus size={14} /> Mais uma data
            </button>
          ) : null}
        </div>
      ) : null}

      <p className="text-xs text-brand-graphite/70">
        As sessões entram confirmadas na agenda e no lembrete de véspera. Cada uma só é descontada do pacote quando acontece
        (ou se você decidir que conta, quando a cliente desmarcar ou faltar).
      </p>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <div className="flex flex-wrap justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onSkip} disabled={saving}>
          {skipLabel}
        </Button>
        {ready ? (
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? "Agendando..." : `Agendar ${rows.length} ${rows.length === 1 ? "sessão" : "sessões"}`}
          </Button>
        ) : (
          <Button type="button" onClick={() => check()} disabled={checking || !rows.length}>
            {checking ? "Conferindo..." : problems ? "Conferir de novo" : "Conferir datas na agenda"}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Exceção: sessão que aconteceu e não foi lançada no dia (ex.: antes de o sistema
 * estar pronto). Entra concluída, ocupando uma vaga livre do pacote.
 */
export function PastPackageSessionModal({
  pkg,
  onClose,
  onDone,
}: {
  pkg: CustomerPackage | null;
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <Modal open={!!pkg} onClose={onClose} title="Registrar sessão já feita" widthClassName="max-w-lg">
      {pkg ? <PastPackageSessionForm key={pkg.id} pkg={pkg} onClose={onClose} onDone={onDone} /> : null}
    </Modal>
  );
}

function PastPackageSessionForm({ pkg, onClose, onDone }: { pkg: CustomerPackage; onClose: () => void; onDone: () => void }) {
  const today = todayDateStr();
  const [date, setDate] = useState(addDaysToDateStr(today, -1));
  const [time, setTime] = useState("10:00");
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [professionalId, setProfessionalId] = useState("");
  const [consumeStock, setConsumeStock] = useState(false);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listProfessionalsAction().then((list) => {
      setProfessionals(list);
      setProfessionalId((current) => current || list[0]?.id || "");
    });
  }, []);

  const free = freeSessions(pkg);

  async function save() {
    setSaving(true);
    try {
      setError(null);
      const result = await recordPastPackageSessionAction(pkg.id, {
        date,
        startTime: time,
        professionalId: professionalId || null,
        consumeStock,
        notes: notes.trim() || undefined,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onDone();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSaving(false);
    }
  }

  if (free === 0) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-brand-graphite/70">
          Não sobra sessão livre neste pacote. Se a sessão já estava agendada, abra ela na agenda e conclua por lá.
        </p>
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-brand-graphite/70">
        <strong className="text-brand-graphite">{pkg.name}</strong> · {pkg.sessionsUsed} de {pkg.sessionsTotal} feitas. Use para
        uma sessão que já aconteceu e não foi lançada no dia: ela entra como concluída e conta no pacote.
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor="pps-date">Data da sessão</FieldLabel>
          <Input id="pps-date" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
          {date ? <p className="mt-1 text-xs capitalize text-brand-graphite/70">{formatWeekdayPtBR(date)}</p> : null}
        </div>
        <div>
          <FieldLabel htmlFor="pps-time">Horário</FieldLabel>
          <Input id="pps-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        {professionals.length > 1 ? (
          <div className="sm:col-span-2">
            <FieldLabel htmlFor="pps-professional">Quem atendeu</FieldLabel>
            <Select id="pps-professional" value={professionalId} onChange={(e) => setProfessionalId(e.target.value)}>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="sm:col-span-2">
          <FieldLabel htmlFor="pps-notes">Observação (opcional)</FieldLabel>
          <Input id="pps-notes" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </div>

      <label className="flex items-start gap-2 text-sm text-brand-graphite">
        <input
          type="checkbox"
          checked={consumeStock}
          onChange={(e) => setConsumeStock(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-brand-beige"
        />
        <span>
          Baixar do estoque os produtos usados no serviço
          <span className="block text-xs text-brand-graphite/70">
            Deixe desmarcado se o estoque foi contado depois dessa sessão: ele já está sem o que foi usado.
          </span>
        </span>
      </label>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <div className="flex flex-wrap justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
          Cancelar
        </Button>
        <Button type="button" onClick={save} disabled={saving || !date || !time || date > today}>
          {saving ? "Registrando..." : "Registrar sessão"}
        </Button>
      </div>
    </div>
  );
}

export function PackageSessionsModal({
  open,
  pkg,
  onClose,
  onDone,
  initialDate,
  initialTime,
  count,
}: {
  open: boolean;
  pkg: CustomerPackage | null;
  onClose: () => void;
  onDone: () => void;
  initialDate?: string;
  initialTime?: string;
  count?: number;
}) {
  return (
    <Modal open={open} onClose={onClose} title={count === 1 ? "Marcar reposição" : "Agendar sessões"} widthClassName="max-w-lg">
      {pkg && open ? (
        <PackageSessionsForm
          key={pkg.id}
          pkg={pkg}
          initialDate={initialDate}
          initialTime={initialTime}
          count={count}
          onDone={onDone}
          onSkip={onClose}
        />
      ) : null}
    </Modal>
  );
}
