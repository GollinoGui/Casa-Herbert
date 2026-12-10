/**
 * Por que uma chamada ao servidor falhou, em palavras de quem não é de computador.
 * Em produção o Next esconde a mensagem real do erro de uma Server Action, então a
 * causa é descoberta perguntando ao /admin/status: tem internet? a versão mudou? a
 * sessão ainda vale? Só no navegador.
 */

export type ProblemKind = "offline" | "updated" | "session" | "server";

export interface Problem {
  kind: ProblemKind;
  title: string;
  text: string;
  /** Rótulo do botão que resolve. */
  action: string;
}

export const PROBLEMS: Record<ProblemKind, Omit<Problem, "kind">> = {
  offline: {
    title: "Sem internet",
    text: "O computador perdeu a conexão com a internet, então o painel não consegue buscar nem salvar nada. Confira o Wi-Fi ou o cabo. Se estava salvando, veja se já foi gravado antes de repetir. Quando a internet voltar, clique no botão.",
    action: "Tentar de novo",
  },
  updated: {
    title: "O painel foi atualizado",
    text: "Saiu uma versão nova do painel e esta tela ainda é a antiga. Por isso as listas podem aparecer vazias. Clique no botão para carregar a versão nova (é o mesmo que apertar F5).",
    action: "Atualizar a página",
  },
  session: {
    title: "Sua entrada no painel venceu",
    text: "Por segurança, o painel pede o e-mail e a senha de novo depois de algumas horas. Clique no botão e entre de novo. Nenhum dado salvo foi perdido.",
    action: "Entrar de novo",
  },
  server: {
    title: "O sistema não conseguiu concluir",
    text: "Algo falhou do lado do servidor. Tente de novo. Se continuar, anote o que estava fazendo e o horário e avise o suporte.",
    action: "Tentar de novo",
  },
};

export const PANEL_BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? "";

export async function fetchPanelStatus(checkSession = false): Promise<{ build: string; signedIn?: boolean } | null> {
  try {
    const res = await fetch(`/admin/status${checkSession ? "?sessao=1" : ""}`, { cache: "no-store" });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function diagnoseFailure(): Promise<Problem> {
  const kind = await diagnoseKind();
  return { kind, ...PROBLEMS[kind] };
}

async function diagnoseKind(): Promise<ProblemKind> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return "offline";
  const status = await fetchPanelStatus(true);
  if (!status) return "offline";
  if (PANEL_BUILD && status.build && status.build !== PANEL_BUILD) return "updated";
  if (status.signedIn === false) return "session";
  return "server";
}

/** O que o botão do aviso faz. "server" e "offline" ficam por conta de quem mostrou o aviso. */
export function resolveProblem(kind: ProblemKind) {
  if (kind === "updated") window.location.reload();
  else if (kind === "session") {
    window.location.href = `/admin/login?next=${encodeURIComponent(window.location.pathname)}&motivo=sessao`;
  }
}

const EVENT = "painel:problema";

/**
 * Mostra o aviso fixo do painel (PanelHealth) e devolve o diagnóstico para a tela usar também.
 * `shownByScreen`: a tela já mostra o erro dentro da janela, então a falha "server" não ganha o
 * aviso fixo por cima (ele cobria os botões). Sem internet, versão nova e sessão vencida continuam.
 */
export async function reportFailure(error: unknown, { shownByScreen = false } = {}): Promise<Problem> {
  console.error(error);
  const problem = await diagnoseFailure();
  if (!(shownByScreen && problem.kind === "server")) {
    window.dispatchEvent(new CustomEvent<Problem>(EVENT, { detail: problem }));
  }
  return problem;
}

export function onProblem(listener: (problem: Problem) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<Problem>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}

/**
 * Erros que vêm de uma chamada ao servidor (action ou rede). Outras promessas
 * rejeitadas (bibliotecas, leitura de comprovante) não viram aviso.
 */
export function looksLikeServerFailure(reason: unknown): boolean {
  // Erro lançado no servidor chega ao navegador com `digest` e a mensagem escondida.
  if (reason && typeof reason === "object" && "digest" in reason) return true;
  const message = reason instanceof Error ? reason.message : String(reason ?? "");
  return /server components render|unexpected response|server action|failed to fetch|networkerror|load failed|não autorizado|fetch failed/i.test(
    message
  );
}
