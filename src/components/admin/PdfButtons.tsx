"use client";

import { useState } from "react";
import { FileDown, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { PdfOutput } from "@/lib/pdf/output";

/** Par "Baixar PDF" + "Imprimir" para qualquer PDF do painel. Erro fica com quem chama. */
export function PdfButtons({
  onMake,
  downloadLabel = "Baixar PDF",
  disabled = false,
}: {
  onMake: (output: PdfOutput) => Promise<void>;
  downloadLabel?: string;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState<PdfOutput | null>(null);

  async function run(output: PdfOutput) {
    setBusy(output);
    try {
      await onMake(output);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => run("download")} disabled={disabled || busy !== null}>
        {busy === "download" ? <Loader2 size={16} className="animate-spin" /> : <FileDown size={16} aria-hidden="true" />}{" "}
        {busy === "download" ? "Gerando..." : downloadLabel}
      </Button>
      <Button type="button" variant="secondary" onClick={() => run("print")} disabled={disabled || busy !== null}>
        {busy === "print" ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} aria-hidden="true" />}{" "}
        {busy === "print" ? "Preparando..." : "Imprimir"}
      </Button>
    </>
  );
}
