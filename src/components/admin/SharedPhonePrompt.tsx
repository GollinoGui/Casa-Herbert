"use client";

import { Button } from "@/components/ui/Button";

/** Celular já cadastrado em outra ficha: pergunta se é parente antes de cadastrar no mesmo número. */
export function SharedPhonePrompt({
  ownerName,
  saving = false,
  onConfirm,
  onCancel,
}: {
  ownerName: string;
  saving?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div role="alert" className="rounded-xl border border-brand-gold/40 bg-brand-gold/10 p-3 text-sm text-brand-graphite">
      <p>
        Esse celular já está cadastrado para <strong>{ownerName}</strong>.
      </p>
      <p className="mt-1">
        É parente (filha, filho, mãe...) que vai receber as mensagens nesse mesmo celular? Se for, a ficha nova fica
        separada, com o número de {ownerName}.
      </p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" className="!px-3 !py-2" onClick={onCancel}>
          Não, vou corrigir o número
        </Button>
        <Button type="button" className="!px-3 !py-2" onClick={onConfirm} disabled={saving}>
          {saving ? "Salvando..." : "Sim, é parente"}
        </Button>
      </div>
    </div>
  );
}
