"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AlertTriangle, LogIn, RefreshCw, WifiOff, X } from "lucide-react";
import {
  PANEL_BUILD,
  PROBLEMS,
  fetchPanelStatus,
  looksLikeServerFailure,
  onProblem,
  reportFailure,
  resolveProblem,
  type Problem,
} from "@/lib/panel/problems";

const CHECK_EVERY_MS = 5 * 60 * 1000;

const ICONS = { offline: WifiOff, updated: RefreshCw, session: LogIn, server: AlertTriangle };

/**
 * Aviso fixo do painel para o que impede de trabalhar: sem internet, versão nova no
 * ar (a aba antiga não consegue mais chamar o servidor) ou entrada vencida. Também
 * pega falha de chamada ao servidor que nenhuma tela tratou, para nada falhar calado.
 */
export function PanelHealth() {
  const router = useRouter();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [mounted, setMounted] = useState(false);

  const checkVersion = useCallback(async () => {
    const status = await fetchPanelStatus();
    if (!status?.build || !PANEL_BUILD || status.build === PANEL_BUILD) return;
    // Sem janela aberta não há nada digitado a perder: troca sozinho.
    if (!document.querySelector('[role="dialog"]')) window.location.reload();
    else setProblem({ kind: "updated", ...PROBLEMS.updated });
  }, []);

  useEffect(() => {
    setMounted(true);
    if (!navigator.onLine) setProblem({ kind: "offline", ...PROBLEMS.offline });

    const offProblem = onProblem(setProblem);
    const onOffline = () => setProblem({ kind: "offline", ...PROBLEMS.offline });
    const onOnline = () => {
      setProblem((p) => (p?.kind === "offline" ? null : p));
      router.refresh();
      checkVersion();
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      if (looksLikeServerFailure(e.reason)) reportFailure(e.reason);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") checkVersion();
    };

    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("unhandledrejection", onRejection);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(checkVersion, CHECK_EVERY_MS);
    return () => {
      offProblem();
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("unhandledrejection", onRejection);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [router, checkVersion]);

  if (!mounted || !problem) return null;

  const Icon = ICONS[problem.kind];
  function act() {
    if (!problem) return;
    if (problem.kind === "updated" || problem.kind === "session") return resolveProblem(problem.kind);
    setProblem(null);
    router.refresh();
  }

  // Portal: o shell do painel cria um contexto de empilhamento (z-[1]) que deixaria o aviso atrás das janelas.
  return createPortal(
    <div
      role="alert"
      className="fixed inset-x-3 bottom-[calc(0.75rem+var(--barra-atalhos))] z-[100] mx-auto max-w-lg rounded-2xl border-2 border-red-300 bg-red-50 p-4 shadow-lift sm:inset-x-auto sm:left-1/2 sm:w-[32rem] sm:-translate-x-1/2"
    >
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-6 w-6 shrink-0 text-red-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-red-800">{problem.title}</p>
          <p className="mt-1 text-sm leading-relaxed text-red-900/90">{problem.text}</p>
          <button
            type="button"
            onClick={act}
            className="mt-3 inline-flex items-center gap-2 rounded-xl bg-red-700 px-5 py-2.5 text-sm font-semibold text-snow hover:bg-red-800"
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {problem.action}
          </button>
        </div>
        <button
          type="button"
          onClick={() => setProblem(null)}
          aria-label="Fechar aviso"
          className="shrink-0 rounded-lg p-1 text-red-800/70 hover:bg-red-100"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
    </div>,
    document.body
  );
}
