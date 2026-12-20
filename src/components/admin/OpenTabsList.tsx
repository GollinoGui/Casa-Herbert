"use client";

import { useState } from "react";
import { ClipboardList, Loader2, MessageCircle, Printer } from "lucide-react";
import { Button, LinkButton } from "@/components/ui/Button";
import { buildWhatsAppLink } from "@/lib/booking/whatsapp";
import { draftTotals, makeTabSlip, tabMessage } from "@/lib/reservations/reservation";
import { reportFailure } from "@/lib/panel/problems";
import { formatBRL } from "@/lib/utils/money";
import { formatChipDatePtBR, salonDateOf, todayDateStr } from "@/lib/utils/date-format";
import type { SaleDraft } from "@/types";

/** Comandas abertas (vendas montadas e não fechadas), a mais antiga primeiro. */
export function OpenTabsList({ drafts, onOpen }: { drafts: SaleDraft[]; onOpen: (d: SaleDraft) => void }) {
  const today = todayDateStr();
  return (
    <section data-guia="comandas" className="rounded-2xl border border-brand-beige bg-white p-4">
      <h2 className="flex items-center gap-2 font-serif text-lg text-brand-forest">
        <ClipboardList size={18} aria-hidden="true" /> Comandas abertas
      </h2>
      <p className="mt-0.5 text-xs text-brand-graphite/70">
        Ainda não pagas: o estoque só baixa quando fechar. Abra para acrescentar itens, imprimir ou receber.
      </p>
      <ul data-cascata className="mt-3 grid grid-cols-1 gap-2 lg:grid-cols-2">
        {drafts.map((d) => (
          <li key={d.id} className="rounded-xl border border-brand-beige p-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-medium text-brand-graphite">{d.customerName}</p>
                <p className="text-xs text-brand-graphite/70">
                  Aberta {formatChipDatePtBR(salonDateOf(d.createdAt))}
                  {d.pickupDate ? ` · retira ${formatChipDatePtBR(d.pickupDate)}` : ""}
                </p>
                {d.pickupDate && d.pickupDate < today ? (
                  <p className="text-xs font-medium text-amber-800">Passou do dia combinado para retirar.</p>
                ) : null}
              </div>
              <span className="shrink-0 font-semibold tabular-nums text-brand-graphite">{formatBRL(draftTotals(d).total)}</span>
            </div>
            <ul className="mt-2 space-y-0.5 text-brand-graphite/80">
              {d.items.map((i, index) => (
                <li key={index}>
                  {i.quantity}× {i.description}
                </li>
              ))}
            </ul>
            {d.notes ? <p className="mt-1 whitespace-pre-line text-xs text-brand-graphite/70">{d.notes}</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" className="!px-3 !py-1.5 text-xs" onClick={() => onOpen(d)}>
                <ClipboardList size={14} aria-hidden="true" /> Abrir comanda
              </Button>
              <PrintTabButton draft={d} />
              {d.customerPhone ? (
                <LinkButton
                  href={buildWhatsAppLink(d.customerPhone, tabMessage(d))}
                  target="_blank"
                  rel="noopener noreferrer"
                  variant="secondary"
                  className="!px-3 !py-1.5 text-xs"
                >
                  <MessageCircle size={14} aria-hidden="true" /> Avisar no WhatsApp
                </LinkButton>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PrintTabButton({ draft }: { draft: SaleDraft }) {
  const [printing, setPrinting] = useState(false);

  async function print() {
    setPrinting(true);
    try {
      await makeTabSlip(
        {
          customerName: draft.customerName,
          customerPhone: draft.customerPhone,
          lines: draft.items,
          discountCents: draftTotals(draft).discount,
          pickupDate: draft.pickupDate,
        },
        "print"
      );
    } catch (err) {
      void reportFailure(err);
    } finally {
      setPrinting(false);
    }
  }

  return (
    <Button type="button" variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={print} disabled={printing}>
      {printing ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} aria-hidden="true" />}
      {printing ? "Preparando..." : "Imprimir"}
    </Button>
  );
}
