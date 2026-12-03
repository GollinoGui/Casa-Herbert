import type { CashDrawerPreview } from "@/types";
import { formatShortDatePtBR, salonDateOf } from "@/lib/utils/date-format";

/** A partir desta hora, caixa aberto ou com dinheiro movimentado vira lembrete de fechar. */
export const CASH_CLOSE_REMINDER_TIME = "18:00";

export interface CashReminder {
  /** "alerta": caixa de outro dia ficou aberto. "aviso": hora de fechar o de hoje. */
  tone: "alerta" | "aviso";
  title: string;
  detail: string;
  /** Dia da abertura esquecida, quando é o caso. */
  forgottenSince: string | null;
}

export function cashDrawerReminder(preview: CashDrawerPreview, today: string, now: string): CashReminder | null {
  const openedOn = preview.isOpen && preview.openedAt ? salonDateOf(preview.openedAt) : null;

  if (openedOn && openedOn < today) {
    return {
      tone: "alerta",
      title: `O caixa de ${formatShortDatePtBR(openedOn)} ficou aberto`,
      detail: "Ninguém fechou. Conte a gaveta e feche antes de abrir o de hoje.",
      forgottenSince: openedOn,
    };
  }
  if (now >= CASH_CLOSE_REMINDER_TIME && (preview.isOpen || preview.cashInCents > 0 || preview.cashOutCents > 0)) {
    return {
      tone: "aviso",
      title: "Fechar o caixa de hoje",
      detail: preview.isOpen ? "O caixa está aberto." : "Houve movimento em dinheiro desde o último fechamento.",
      forgottenSince: null,
    };
  }
  return null;
}
