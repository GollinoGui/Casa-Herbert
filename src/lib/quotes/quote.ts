import { formatBRL } from "@/lib/utils/money";
import { formatShortDatePtBR, todayDateStr } from "@/lib/utils/date-format";
import { formatPercent } from "@/lib/utils/discount";
import { finishPdf, type PdfOutput } from "@/lib/pdf/output";

export interface QuoteLine {
  key: string;
  type: "service" | "product" | "package" | "custom";
  refId: string | null;
  description: string;
  /** Pacote: "4 sessões de Terapia capilar". */
  detail: string | null;
  /** Pacote: quantas sessões, para mostrar o valor de cada uma. */
  sessions: number | null;
  unitPriceCents: number;
  quantity: number;
}

export interface Quote {
  customerName: string | null;
  lines: QuoteLine[];
  discountCents: number;
  /** Desconto dado em %: aparece ao lado do rótulo ("Desconto (10%)"). */
  discountBps: number | null;
  validUntil: string | null;
  notes: string;
}

export const quoteSubtotal = (q: Quote) => q.lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
export const quoteTotal = (q: Quote) => Math.max(0, quoteSubtotal(q) - q.discountCents);

const discountLabel = (q: Quote) => (q.discountBps ? `Desconto (${formatPercent(q.discountBps)})` : "Desconto");

function lineDetail(l: QuoteLine): string | null {
  if (l.type !== "package" || !l.sessions) return l.detail;
  const each = `${formatBRL(Math.round(l.unitPriceCents / l.sessions))} por sessão`;
  return l.detail ? `${l.detail} · ${each}` : each;
}

/** Texto para o WhatsApp (o *trecho* sai em negrito lá). */
export function quoteMessage(q: Quote): string {
  const firstName = q.customerName?.trim().split(/\s+/)[0];
  const out = [`Olá${firstName ? `, ${firstName}` : ""}! Segue o seu orçamento da Casa Herbert:`, ""];
  for (const l of q.lines) {
    const qty = l.quantity > 1 ? `${l.quantity}x ` : "";
    out.push(`• ${qty}${l.description}: ${formatBRL(l.unitPriceCents * l.quantity)}`);
    const detail = lineDetail(l);
    if (detail) out.push(`   ${detail}`);
  }
  out.push("");
  if (q.discountCents > 0) {
    out.push(`Subtotal: ${formatBRL(quoteSubtotal(q))}`);
    out.push(`${discountLabel(q)}: − ${formatBRL(q.discountCents)}`);
  }
  out.push(`*Total: ${formatBRL(quoteTotal(q))}*`);
  if (q.validUntil) out.push(`Orçamento válido até ${formatShortDatePtBR(q.validUntil)}.`);
  if (q.notes.trim()) out.push("", q.notes.trim());
  return out.join("\n");
}

// Papel é sempre claro, não segue o tema do painel (mesmas cores do relatório).
const INK: [number, number, number] = [38, 38, 38];
const MUTED: [number, number, number] = [110, 110, 110];
const ACCENT: [number, number, number] = [47, 79, 62];
const ROW_ALT: [number, number, number] = [246, 244, 238];

/** Gera o PDF no navegador e baixa ou imprime. jspdf só carrega no clique. */
export async function makeQuotePdf(q: Quote, output: PdfOutput) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const margin = 40;
  const pageWidth = doc.internal.pageSize.getWidth();
  const today = todayDateStr();
  let y = margin;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(...ACCENT);
  doc.text("Casa Herbert", margin, y + 8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...MUTED);
  doc.text("Embelezamento e Saúde Capilar", margin, y + 24);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(...INK);
  doc.text("Orçamento", pageWidth - margin, y + 8, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...MUTED);
  doc.text(`Emitido em ${formatShortDatePtBR(today)}`, pageWidth - margin, y + 24, { align: "right" });
  if (q.validUntil) doc.text(`Válido até ${formatShortDatePtBR(q.validUntil)}`, pageWidth - margin, y + 38, { align: "right" });
  y += 60;

  if (q.customerName) {
    doc.setFontSize(11);
    doc.setTextColor(...INK);
    doc.text(`Cliente: ${q.customerName}`, margin, y);
    y += 14;
  }

  autoTable(doc, {
    startY: y + 6,
    margin: { left: margin, right: margin },
    styles: { font: "helvetica", fontSize: 10, textColor: INK, cellPadding: 6 },
    headStyles: { fillColor: ACCENT, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: ROW_ALT },
    head: [["Item", "Qtd.", "Valor unit.", "Total"]],
    body: q.lines.map((l) => {
      const detail = lineDetail(l);
      return [
        detail ? `${l.description}\n${detail}` : l.description,
        String(l.quantity),
        formatBRL(l.unitPriceCents),
        formatBRL(l.unitPriceCents * l.quantity),
      ];
    }),
    columnStyles: { 1: { halign: "center", cellWidth: 40 }, 2: { halign: "right", cellWidth: 80 }, 3: { halign: "right", cellWidth: 80 } },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;

  const right = pageWidth - margin;
  doc.setFontSize(11);
  doc.setTextColor(...MUTED);
  if (q.discountCents > 0) {
    doc.text("Subtotal", right - 180, y);
    doc.text(formatBRL(quoteSubtotal(q)), right, y, { align: "right" });
    y += 16;
    doc.text(discountLabel(q), right - 180, y);
    doc.text(`- ${formatBRL(q.discountCents)}`, right, y, { align: "right" });
    y += 18;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(...ACCENT);
  doc.text("Total", right - 180, y);
  doc.text(formatBRL(quoteTotal(q)), right, y, { align: "right" });
  y += 30;

  if (q.notes.trim()) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(doc.splitTextToSize(q.notes.trim(), pageWidth - margin * 2), margin, y);
  }

  const slug = (q.customerName ?? "cliente").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
  finishPdf(doc, `orcamento-${slug}-${today}.pdf`, output);
}
