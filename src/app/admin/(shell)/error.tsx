"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { diagnoseFailure, resolveProblem, type Problem } from "@/lib/panel/problems";

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [problem, setProblem] = useState<Problem | null>(null);

  useEffect(() => {
    console.error(error);
    diagnoseFailure().then(setProblem);
  }, [error]);

  function act() {
    if (problem && (problem.kind === "updated" || problem.kind === "session")) resolveProblem(problem.kind);
    else reset();
  }

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center rounded-2xl border border-brand-forest/10 bg-white p-8 text-center shadow-soft">
      <AlertTriangle className="h-9 w-9 text-brand-gold" aria-hidden="true" />
      <h1 className="mt-4 font-serif text-2xl text-brand-forest">
        {problem?.title ?? "Não foi possível abrir esta parte do painel"}
      </h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-brand-graphite/80">
        {problem ? problem.text : "Verificando o motivo..."}
      </p>
      <Button variant="primary" className="mt-6" onClick={act} disabled={!problem}>
        {problem?.action ?? "Aguarde..."}
      </Button>
      {problem?.kind === "server" && error.digest ? (
        <p className="mt-4 text-xs text-brand-graphite/70">Código para o suporte: {error.digest}</p>
      ) : null}
    </div>
  );
}
