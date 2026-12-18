"use client";

import { useState } from "react";
import { PdfButtons } from "@/components/admin/PdfButtons";
import type { PdfOutput } from "@/lib/pdf/output";
import { getDayRouteAction } from "@/lib/actions/admin/appointments";
import { addDaysToDateStr, nowTimeStr, todayDateStr } from "@/lib/utils/date-format";

/** Depois das 18h o roteiro que interessa é o de amanhã. */
function defaultDate() {
  const today = todayDateStr();
  return nowTimeStr() >= "18:00" ? addDaysToDateStr(today, 1) : today;
}

export function DayRouteButton() {
  const [date, setDate] = useState(defaultDate);
  const [error, setError] = useState<string | null>(null);

  async function generate(output: PdfOutput) {
    setError(null);
    try {
      const [items, { exportDayRoutePdf }] = await Promise.all([
        getDayRouteAction(date),
        import("@/lib/reports/day-route-pdf"),
      ]);
      await exportDayRoutePdf(date, items, output);
    } catch {
      setError("Não foi possível gerar o roteiro. Tente de novo.");
    }
  }

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="roteiro-data">
          Dia do roteiro
        </label>
        <input
          id="roteiro-data"
          type="date"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="min-h-11 rounded-xl border border-brand-beige bg-white px-3 text-sm text-brand-graphite"
        />
        <PdfButtons onMake={generate} downloadLabel="Roteiro do dia" />
      </div>
      {error ? (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
