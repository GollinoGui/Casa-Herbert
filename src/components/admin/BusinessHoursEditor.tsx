"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { Switch } from "@/components/ui/Switch";
import { replaceBusinessHoursForWeekdayAction } from "@/lib/actions/admin/business-hours";
import { WEEKDAY_LABELS } from "@/lib/booking/constants";
import { formatShortDatePtBR } from "@/lib/utils/date-format";
import type { AppointmentWithRelations, BusinessHourRule, TimeRange } from "@/types";

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DEFAULT_RANGE: TimeRange = { startTime: "09:00", endTime: "18:00" };

type ByWeekday = Record<number, TimeRange[]>;

function groupByWeekday(businessHours: BusinessHourRule[]): ByWeekday {
  const grouped: ByWeekday = {};
  for (let w = 0; w < 7; w++) {
    grouped[w] = businessHours
      .filter((b) => b.weekday === w)
      .map((b) => ({ startTime: b.startTime, endTime: b.endTime }));
  }
  return grouped;
}

const sameRanges = (a: TimeRange[], b: TimeRange[]) =>
  a.length === b.length && a.every((r, i) => r.startTime === b[i].startTime && r.endTime === b[i].endTime);

const describe = (ranges: TimeRange[]) => ranges.map((r) => `${r.startTime} às ${r.endTime}`).join(" e ");

export function BusinessHoursEditor({ businessHours }: { businessHours: BusinessHourRule[] }) {
  const router = useRouter();
  const [saved, setSaved] = useState<ByWeekday>(() => groupByWeekday(businessHours));
  const [draft, setDraft] = useState<ByWeekday>(() => groupByWeekday(businessHours));
  // Ao fechar um dia, guarda o horário dele para voltar igual se reabrir.
  const [beforeClosing, setBeforeClosing] = useState<ByWeekday>({});
  const [savingWeekday, setSavingWeekday] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [warnings, setWarnings] = useState<AppointmentWithRelations[]>([]);

  function setDay(weekday: number, ranges: TimeRange[]) {
    setDraft((prev) => ({ ...prev, [weekday]: ranges }));
  }

  async function save(weekday: number, ranges: TimeRange[]) {
    setSavingWeekday(weekday);
    setErrors((prev) => ({ ...prev, [weekday]: "" }));
    try {
      const result = await replaceBusinessHoursForWeekdayAction(weekday, ranges);
      setSaved((prev) => ({ ...prev, [weekday]: ranges }));
      setDay(weekday, ranges);
      setWarnings(result.warnings);
      router.refresh();
    } catch {
      setErrors((prev) => ({ ...prev, [weekday]: "Não deu para salvar. Confira os horários e tente de novo." }));
      return false;
    } finally {
      setSavingWeekday(null);
    }
    return true;
  }

  async function toggleDay(weekday: number, open: boolean) {
    if (open) {
      const restored = beforeClosing[weekday]?.length ? beforeClosing[weekday] : [DEFAULT_RANGE];
      await save(weekday, restored);
      return;
    }
    const current = saved[weekday];
    if (await save(weekday, [])) setBeforeClosing((prev) => ({ ...prev, [weekday]: current }));
  }

  return (
    <div className="space-y-4">
      {warnings.length > 0 ? (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <AlertTriangle className="mt-0.5 shrink-0 text-amber-600" size={20} />
          <div className="flex-1 text-sm text-amber-900">
            <p className="font-medium">
              Atenção: {warnings.length} agendamento(s) futuro(s) não cabem mais no novo horário.
            </p>
            <ul className="mt-2 space-y-1">
              {warnings.map((a) => (
                <li key={a.id}>
                  {a.customer.fullName} — {formatShortDatePtBR(a.date)} às {a.startTime} ({a.service.name})
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs">
              Nada foi cancelado automaticamente. Entre em contato com os clientes para reagendar ou ajuste o
              horário.
            </p>
          </div>
          <button onClick={() => setWarnings([])} className="text-amber-600 hover:text-amber-800" aria-label="Fechar aviso">
            <X size={16} />
          </button>
        </div>
      ) : null}

      {WEEK_ORDER.map((weekday) => {
        const label = WEEKDAY_LABELS[weekday];
        const ranges = draft[weekday];
        const open = saved[weekday].length > 0;
        const saving = savingWeekday === weekday;
        const dirty = !sameRanges(ranges, saved[weekday]);

        return (
          <div key={weekday} className="rounded-xl border border-brand-beige p-2">
            <Switch
              checked={open}
              onChange={(next) => toggleDay(weekday, next)}
              disabled={saving}
              label={label}
              description={
                saving ? "Salvando..." : open ? `Atende das ${describe(saved[weekday])}` : "Não atende — ninguém consegue marcar neste dia"
              }
            />

            {open ? (
              <div className="space-y-2 px-3 pb-2 pt-1">
                {ranges.map((range, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <Input
                      type="time"
                      aria-label={`${label}: início`}
                      value={range.startTime}
                      onChange={(e) => setDay(weekday, ranges.map((r, i) => (i === index ? { ...r, startTime: e.target.value } : r)))}
                      className="min-w-0 flex-1"
                    />
                    <span className="shrink-0 text-brand-graphite/70">até</span>
                    <Input
                      type="time"
                      aria-label={`${label}: fim`}
                      value={range.endTime}
                      onChange={(e) => setDay(weekday, ranges.map((r, i) => (i === index ? { ...r, endTime: e.target.value } : r)))}
                      className="min-w-0 flex-1"
                    />
                    {ranges.length > 1 ? (
                      <button
                        onClick={() => setDay(weekday, ranges.filter((_, i) => i !== index))}
                        className="shrink-0 rounded-lg p-2.5 text-brand-graphite/70 hover:bg-red-50 hover:text-red-600"
                        aria-label="Remover intervalo"
                      >
                        <Trash2 size={16} />
                      </button>
                    ) : null}
                  </div>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    onClick={() => setDay(weekday, [...ranges, DEFAULT_RANGE])}
                    className="-mx-2 flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-medium text-brand-forest hover:underline"
                  >
                    <Plus size={14} /> Adicionar intervalo
                  </button>
                  {dirty ? (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setDay(weekday, saved[weekday])}
                        className="rounded-lg px-3 py-2 text-xs text-brand-graphite/70 hover:text-brand-graphite"
                      >
                        Desfazer
                      </button>
                      <Button
                        variant="secondary"
                        className="!px-4 !py-2 text-xs"
                        onClick={() => save(weekday, ranges)}
                        disabled={saving}
                      >
                        {saving ? "Salvando..." : "Salvar horário"}
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {errors[weekday] ? <p className="px-3 pb-2 text-xs text-red-600">{errors[weekday]}</p> : null}
          </div>
        );
      })}
    </div>
  );
}
