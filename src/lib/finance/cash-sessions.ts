import type { CashClosing, CashDirection, CashOpening, PaymentMethod } from "@/types";

export const CASH_CATEGORY_LABELS: Record<string, string> = {
  venda: "Venda",
  recebimento: "Recebimento",
  conta: "Conta paga",
  compra: "Compra",
  ajuste: "Ajuste",
  estorno: "Estorno",
  comissao: "Comissão",
  repasse: "Repasse de marca",
  saldo_cliente: "Saldo do cliente",
  taxa: "Taxa da maquininha",
};

/** Lançamento do livro-caixa como a tela do caixa mostra. */
export interface DrawerEntry {
  id: string;
  createdAt: string;
  direction: CashDirection;
  amountCents: number;
  category: string;
  description: string;
  paymentMethod: PaymentMethod | null;
  customerName: string | null;
}

export interface MethodTotal {
  method: PaymentMethod;
  inCents: number;
  outCents: number;
  /** Parte de `outCents` que é estorno (venda cancelada, recebimento desfeito): desconta do recebido. */
  refundCents: number;
  /** Parte de `inCents` que é saída desfeita (conta, comissão, taxa): não é recebimento. */
  undoneOutCents: number;
}

/** Um caixa já fechado: tudo que foi lançado entre o fechamento anterior e este. */
export interface PastCashSession {
  closing: CashClosing;
  opening: CashOpening | null;
  totals: MethodTotal[];
  entryCount: number;
  /** Mais recentes primeiro. */
  entries: DrawerEntry[];
}

export interface CurrentCashSession {
  /** Desde quando conta: o último fechamento ou, sem ele, o começo do período carregado. */
  since: string | null;
  /** Abertura em vigor, se houver. */
  opening: CashOpening | null;
  entries: DrawerEntry[];
  totals: MethodTotal[];
}

export function totalsByMethod(entries: DrawerEntry[]): MethodTotal[] {
  const map = new Map<PaymentMethod, MethodTotal>();
  for (const e of entries) {
    if (!e.paymentMethod) continue;
    const t = map.get(e.paymentMethod) ?? { method: e.paymentMethod, inCents: 0, outCents: 0, refundCents: 0, undoneOutCents: 0 };
    if (e.direction === "in") t.inCents += e.amountCents;
    else t.outCents += e.amountCents;
    if (e.direction === "out" && e.category === "estorno") t.refundCents += e.amountCents;
    if (e.direction === "in" && e.category === "estorno") t.undoneOutCents += e.amountCents;
    map.set(e.paymentMethod, t);
  }
  return [...map.values()].sort((a, b) => b.inCents - a.inCents || b.outCents - a.outCents);
}

/** O que entrou no caixa já descontado o que foi estornado (venda cancelada não conta como recebida). */
export function receivedCents(totals: MethodTotal[]): number {
  return totals.reduce((s, t) => s + t.inCents - t.undoneOutCents - t.refundCents, 0);
}

/**
 * Agrupa os lançamentos por caixa. A fronteira é o fechamento (created_at), como em
 * close_cash_drawer: o lançamento conta no primeiro fechamento feito depois dele.
 * `closings` traz um a mais que o exibido só para servir de início do mais antigo.
 */
export function buildCashSessions(
  closings: CashClosing[],
  openings: CashOpening[],
  entries: DrawerEntry[],
  shown: number
): { current: CurrentCashSession; past: PastCashSession[] } {
  const asc = [...closings].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const sorted = [...entries].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const inWindow = <T extends { createdAt: string }>(list: T[], from: string | null, to: string | null) =>
    list.filter((x) => {
      const t = Date.parse(x.createdAt);
      return (from == null || t > Date.parse(from)) && (to == null || t <= Date.parse(to));
    });

  const past: PastCashSession[] = asc.map((closing, i) => {
    const from = asc[i - 1]?.createdAt ?? null;
    const list = inWindow(sorted, from, closing.createdAt);
    const opening = inWindow(openings, from, closing.createdAt).at(-1) ?? null;
    return { closing, opening, totals: totalsByMethod(list), entryCount: list.length, entries: [...list].reverse() };
  });

  const since = asc.at(-1)?.createdAt ?? null;
  const currentEntries = inWindow(sorted, since, null);

  return {
    current: { since, opening: inWindow(openings, since, null).at(-1) ?? null, entries: currentEntries.reverse(), totals: totalsByMethod(currentEntries) },
    past: past.reverse().slice(0, shown),
  };
}
