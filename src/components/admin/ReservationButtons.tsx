"use client";

import { useState } from "react";
import { Loader2, MessageCircle, Printer } from "lucide-react";
import { Button, LinkButton } from "@/components/ui/Button";
import { buildWhatsAppLink } from "@/lib/booking/whatsapp";
import { makeReservationLabel, reservationMessage } from "@/lib/reservations/reservation";
import { reportFailure } from "@/lib/panel/problems";
import type { ProductReservation } from "@/types";

/** "Imprimir etiqueta" (para a sacola) + "Avisar no WhatsApp" de uma separação. */
export function ReservationButtons({ reservation }: { reservation: ProductReservation }) {
  const [printing, setPrinting] = useState(false);

  async function print() {
    setPrinting(true);
    try {
      await makeReservationLabel(reservation, "print");
    } catch (err) {
      void reportFailure(err);
    } finally {
      setPrinting(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={print} disabled={printing}>
        {printing ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} aria-hidden="true" />}
        {printing ? "Preparando..." : "Imprimir etiqueta"}
      </Button>
      {reservation.customerPhone ? (
        <LinkButton
          href={buildWhatsAppLink(reservation.customerPhone, reservationMessage(reservation))}
          target="_blank"
          rel="noopener noreferrer"
          variant="secondary"
          className="!px-3 !py-1.5 text-xs"
        >
          <MessageCircle size={14} aria-hidden="true" /> Avisar no WhatsApp
        </LinkButton>
      ) : null}
    </div>
  );
}
