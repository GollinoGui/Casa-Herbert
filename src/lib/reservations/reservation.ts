import type { jsPDF } from "jspdf";
import type { ProductReservation, SaleDraft, SaleDraftLine } from "@/types";
import { discountCentsOf } from "@/lib/utils/discount";
import { formatBRL } from "@/lib/utils/money";
import { formatPhoneDisplay } from "@/lib/utils/phone";
import { addDaysToDateStr, formatChipDatePtBR, formatShortDatePtBR, formatWeekdayPtBR, todayDateStr } from "@/lib/utils/date-format";
import { finishPdf, type PdfOutput } from "@/lib/pdf/output";

export const reservationTotal = (r: Pick<ProductReservation, "items">) =>
  r.items.reduce((s, i) => s + i.priceCents * i.quantity, 0);

/**
 * Unidades separadas por produto. `exceptIds`: agendamento ou comanda que está aberto na tela,
 * cujas unidades já estão nas linhas dele e não contam contra ele mesmo.
 */
export function reservedByProduct(list: ProductReservation[], ...exceptIds: (string | null | undefined)[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of list) {
    if (exceptIds.includes(r.id)) continue;
    for (const i of r.items) out[i.productId] = (out[i.productId] ?? 0) + i.quantity;
  }
  return out;
}

/** "hoje", "amanhã" ou "sexta-feira, 20/12". */
function dayLabel(date: string) {
  const today = todayDateStr();
  if (date === today) return "hoje";
  if (date === addDaysToDateStr(today, 1)) return "amanhã";
  return `${formatWeekdayPtBR(date).toLowerCase()}, ${formatShortDatePtBR(date).slice(0, 5)}`;
}

/** Texto para o WhatsApp (o *trecho* sai em negrito lá). */
export function reservationMessage(r: ProductReservation): string {
  const firstName = r.customerName.trim().split(/\s+/)[0];
  const out = [`Olá${firstName ? `, ${firstName}` : ""}! Já separei para você aqui na Casa Herbert:`, ""];
  for (const i of r.items) out.push(`• ${i.quantity > 1 ? `${i.quantity}x ` : ""}${i.name}: ${formatBRL(i.priceCents * i.quantity)}`);
  out.push("", `*Total: ${formatBRL(reservationTotal(r))}*`);
  if (r.source === "appointment" && r.date && r.startTime) {
    out.push(`Fica guardado para o seu horário de ${dayLabel(r.date)}, às ${r.startTime}.`);
  } else {
    out.push(pickupLine(r.date));
  }
  return out.join("\n");
}

function pickupLine(date: string | null) {
  if (!date) return "Fica guardado aqui, é só passar para retirar.";
  const day = dayLabel(date);
  return `Fica guardado para você retirar ${day === "hoje" || day === "amanhã" ? day : `na ${day}`}.`;
}

export function draftTotals(d: Pick<SaleDraft, "items" | "discount">) {
  const subtotal = d.items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0);
  const discount = Math.min(subtotal, d.discount ? discountCentsOf(d.discount, subtotal) : 0);
  return { subtotal, discount, total: subtotal - discount };
}

/** WhatsApp da comanda aberta: tudo o que está nela (serviço também), com o total a pagar. */
export function tabMessage(d: SaleDraft): string {
  const firstName = d.customerName.trim().split(/\s+/)[0];
  const { discount, total } = draftTotals(d);
  const out = [`Olá${firstName ? `, ${firstName}` : ""}! Já separei para você aqui na Casa Herbert:`, ""];
  for (const i of d.items) out.push(`• ${i.quantity > 1 ? `${i.quantity}x ` : ""}${i.description}: ${formatBRL(i.unitPriceCents * i.quantity)}`);
  if (discount > 0) out.push(`Desconto: − ${formatBRL(discount)}`);
  out.push("", `*Total: ${formatBRL(total)}*`, pickupLine(d.pickupDate));
  return out.join("\n");
}

/** O que vai impresso no papel da sacola: etiqueta de separado ou comanda em aberto. */
export interface Slip {
  /** Canto direito do cabeçalho: "PRODUTOS SEPARADOS", "COMANDA". */
  kind: string;
  customerName: string;
  customerPhone: string;
  /** Linhas abaixo do nome: "Retira: Sex 20/12", serviço. A primeira sai em destaque. */
  info: string[];
  items: { quantity: number; name: string; totalCents: number }[];
  discountCents?: number;
  totalCents: number;
  /** Rodapé em letra pequena. */
  footer: string;
  filename: string;
}

// Largura de bobina térmica; em impressora comum sai no canto da folha, do mesmo tamanho.
const WIDTH = 80 * 2.8346;
const MARGIN = 12;
const INK: [number, number, number] = [20, 20, 20];
const MUTED: [number, number, number] = [90, 90, 90];

function drawSlip(doc: jsPDF, s: Slip): number {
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
  doc.text(s.kind, right, y, { align: "right" });
  y += 10;
  rule();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...INK);
  const name: string[] = doc.splitTextToSize(s.customerName, inner);
  doc.text(name, MARGIN, y + 2);
  y += name.length * 17;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  if (s.customerPhone) {
    doc.setTextColor(...MUTED);
    doc.text(formatPhoneDisplay(s.customerPhone), MARGIN, y);
    y += 14;
  }
  s.info.forEach((line, index) => {
    doc.setTextColor(...(index === 0 ? INK : MUTED));
    const wrapped: string[] = doc.splitTextToSize(line, inner);
    doc.text(wrapped, MARGIN, y);
    y += wrapped.length * 12;
  });
  y += 2;
  rule();

  doc.setFontSize(10);
  doc.setTextColor(...INK);
  for (const i of s.items) {
    const label: string[] = doc.splitTextToSize(`${i.quantity}x ${i.name}`, inner - 64);
    doc.text(label, MARGIN, y);
    doc.text(formatBRL(i.totalCents), right, y, { align: "right" });
    y += label.length * 12 + 4;
  }
  if (s.discountCents) {
    doc.setTextColor(...MUTED);
    doc.text("Desconto", MARGIN, y);
    doc.text(`- ${formatBRL(s.discountCents)}`, right, y, { align: "right" });
    y += 16;
    doc.setTextColor(...INK);
  }
  y += 2;
  rule();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Total", MARGIN, y);
  doc.text(formatBRL(s.totalCents), right, y, { align: "right" });
  y += 16;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  const footer: string[] = doc.splitTextToSize(s.footer, inner);
  doc.text(footer, MARGIN, y);
  return y + (footer.length - 1) * 10 + MARGIN;
}

/** Papel de 80 mm para colar na sacola. Desenha duas vezes: a primeira só mede a altura do papel. */
export async function makeSlipPdf(s: Slip, output: PdfOutput) {
  const { jsPDF } = await import("jspdf");
  const height = drawSlip(new jsPDF({ unit: "pt", format: [WIDTH, 2000] }), s);
  // Com altura menor que a largura, o jsPDF só respeita o tamanho em paisagem.
  const doc = new jsPDF({ unit: "pt", format: [WIDTH, height], orientation: height > WIDTH ? "portrait" : "landscape" });
  drawSlip(doc, s);
  finishPdf(doc, s.filename, output);
}

const slug = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();

export function makeReservationLabel(r: ProductReservation, output: PdfOutput) {
  const info: string[] = [];
  if (r.date) info.push(`Retira: ${formatChipDatePtBR(r.date)}${r.startTime ? ` às ${r.startTime}` : ""}`);
  if (r.serviceName) info.push(r.serviceName);
  return makeSlipPdf(
    {
      kind: "PRODUTOS SEPARADOS",
      customerName: r.customerName,
      customerPhone: r.customerPhone,
      info,
      items: r.items.map((i) => ({ quantity: i.quantity, name: i.name, totalCents: i.priceCents * i.quantity })),
      totalCents: reservationTotal(r),
      footer: `Separado em ${formatShortDatePtBR(todayDateStr())}`,
      filename: `separado-${slug(r.customerName)}-${r.date ?? todayDateStr()}.pdf`,
    },
    output
  );
}

/** Comanda em aberto (venda montada e não fechada), com serviço, desconto e o aviso de que falta pagar. */
export function makeTabSlip(
  tab: {
    customerName: string;
    customerPhone: string;
    lines: SaleDraftLine[];
    discountCents: number;
    pickupDate?: string | null;
    serviceInfo?: string | null;
  },
  output: PdfOutput
) {
  const subtotal = tab.lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
  const info: string[] = [];
  if (tab.pickupDate) info.push(`Retira: ${formatChipDatePtBR(tab.pickupDate)}`);
  if (tab.serviceInfo) info.push(tab.serviceInfo);
  return makeSlipPdf(
    {
      kind: "COMANDA",
      customerName: tab.customerName || "Cliente",
      customerPhone: tab.customerPhone,
      info,
      items: tab.lines.map((l) => ({ quantity: l.quantity, name: l.description || "Item", totalCents: l.unitPriceCents * l.quantity })),
      discountCents: Math.min(tab.discountCents, subtotal),
      totalCents: Math.max(0, subtotal - tab.discountCents),
      footer: `Ainda não pago · impresso em ${formatShortDatePtBR(todayDateStr())}`,
      filename: `comanda-${slug(tab.customerName || "cliente")}-${todayDateStr()}.pdf`,
    },
    output
  );
}
