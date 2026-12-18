import type { jsPDF } from "jspdf";

/** "download" baixa o arquivo; "print" abre a janela de impressão direto. */
export type PdfOutput = "download" | "print";

let printFrame: HTMLIFrameElement | null = null;
let printUrl: string | null = null;

const isMobile = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

export function finishPdf(doc: jsPDF, filename: string, output: PdfOutput) {
  if (output === "download") {
    doc.save(filename);
    return;
  }

  // O frame anterior só sai agora: removê-lo com a janela de impressão aberta cancela a impressão no Chrome.
  printFrame?.remove();
  if (printUrl) URL.revokeObjectURL(printUrl);
  printUrl = URL.createObjectURL(doc.output("blob"));

  // Celular não imprime PDF de dentro de iframe: abre o PDF numa aba, e a impressão sai pelo compartilhar dela.
  if (isMobile()) {
    if (!window.open(printUrl, "_blank")) doc.save(filename);
    return;
  }

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      if (!window.open(printUrl!, "_blank")) doc.save(filename);
    }
  };
  frame.src = printUrl;
  document.body.appendChild(frame);
  printFrame = frame;
}
