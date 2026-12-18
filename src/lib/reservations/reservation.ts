import type { jsPDF } from "jspdf";
import type { ProductReservation } from "@/types";
import { formatBRL } from "@/lib/utils/money";
import { formatPhoneDisplay } from "@/lib/utils/phone";
import { addDaysToDateStr, formatChipDatePtBR, formatShortDatePtBR, formatWeekdayPtBR, todayDateStr } from "@/lib/utils/date-format";
import { finishPdf, type PdfOutput } from "@/lib/pdf/output";

export const reservationTotal = (r: Pick<ProductReservation, "items">) =>
  r.items.reduce((s, i) => s + i.priceCents * i.quantity, 0);

/** Unidades separadas por produto. `exceptAppointmentId`: as do próprio atendimento não contam contra ele. */
export function reservedByProduct(list: ProductReservation[], exceptAppointmentId?: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of list) {
    if (r.appointmentId === exceptAppointmentId) continue;
    for (const i of r.items) out[i.productId] = (out[i.productId] ?? 0) + i.quantity;
  }
  return out;
}

/** "de hoje", "de amanhã" ou "de sexta-feira, 20/12". */
function whenLabel(date: string) {
  const today = todayDateStr();
  if (date === today) return "de hoje";
  if (date === addDaysToDateStr(today, 1)) return "de amanhã";
  return `de ${formatWeekdayPtBR(date).toLowerCase()}, ${formatShortDatePtBR(date).slice(0, 5)}`;
}

/** Texto para o WhatsApp (o *trecho* sai em negrito lá). */
export function reservationMessage(r: ProductReservation): string {
  const firstName = r.customerName.trim().split(/\s+/)[0];
  const out = [`Olá${firstName ? `, ${firstName}` : ""}! Já separei para você aqui na Casa Herbert:`, ""];
  for (const i of r.items) out.push(`• ${i.quantity > 1 ? `${i.quantity}x ` : ""}${i.name}: ${formatBRL(i.priceCents * i.quantity)}`);
  out.push("", `*Total: ${formatBRL(reservationTotal(r))}*`);
  out.push(`Fica guardado para o seu horário ${whenLabel(r.date)}, às ${r.startTime}.`);
  return out.join("\n");
}

// Largura de bobina térmica; em impressora comum sai no canto da folha, do mesmo tamanho.
const WIDTH = 80 * 2.8346;
const MARGIN = 12;
const INK: [number, number, number] = [20, 20, 20];
const MUTED: [number, number, number] = [90, 90, 90];

function drawLabel(doc: jsPDF, r: ProductReservation): number {
  const right = WIDTH - MARGIN;
  const inner = WIDTH - MARGIN * 2;
  let y = MARGIN + 10;

  const rule = () => {
    doc.setDrawColor(...MUTED);
    doc.setLineDashPattern([2, 2], 0);
    doc.line(MARGIN, y, right, y);
    doc.setLineDashPattern([], 0);
    y += 14;
  };

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(...INK);
  doc.text("Casa Herbert", MARGIN, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text("PRODUTOS SEPARADOS", right, y, { align: "right" });
  y += 10;
  rule();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...INK);
  const name: string[] = doc.splitTextToSize(r.customerName, inner);
  doc.text(name, MARGIN, y + 2);
  y += name.length * 17;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  if (r.customerPhone) {
    doc.setTextColor(...MUTED);
    doc.text(formatPhoneDisplay(r.customerPhone), MARGIN, y);
    y += 14;
  }
  doc.setTextColor(...INK);
  doc.text(`Retira: ${formatChipDatePtBR(r.date)} às ${r.startTime}`, MARGIN, y);
  y += 12;
  if (r.serviceName) {
    doc.setTextColor(...MUTED);
    const service: string[] = doc.splitTextToSize(r.serviceName, inner);
    doc.text(service, MARGIN, y);
    y += service.length * 12;
  }
  y += 2;
  rule();

  doc.setFontSize(10);
  doc.setTextColor(...INK);
  for (const i of r.items) {
    const label: string[] = doc.splitTextToSize(`${i.quantity}x ${i.name}`, inner - 64);
    doc.text(label, MARGIN, y);
    doc.text(formatBRL(i.priceCents * i.quantity), right, y, { align: "right" });
    y += label.length * 12 + 4;
  }
  y += 2;
  rule();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Total", MARGIN, y);
  doc.text(formatBRL(reservationTotal(r)), right, y, { align: "right" });
  y += 16;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(`Separado em ${formatShortDatePtBR(todayDateStr())}`, MARGIN, y);
  return y + MARGIN;
}

/** Etiqueta para colar na sacola. Desenha duas vezes: a primeira só mede a altura do papel. */
export async function makeReservationLabel(r: ProductReservation, output: PdfOutput) {
  const { jsPDF } = await import("jspdf");
  const height = drawLabel(new jsPDF({ unit: "pt", format: [WIDTH, 2000] }), r);
  // Com altura menor que a largura, o jsPDF só respeita o tamanho em paisagem.
  const doc = new jsPDF({ unit: "pt", format: [WIDTH, height], orientation: height > WIDTH ? "portrait" : "landscape" });
  drawLabel(doc, r);
  const slug = r.customerName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
  finishPdf(doc, `separado-${slug}-${r.date}.pdf`, output);
}
