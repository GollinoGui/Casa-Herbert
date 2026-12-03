/** Minúsculas, sem acento e sem espaço sobrando: "  Márcia  " → "marcia". */
export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function words(text: string): string[] {
  return normalizeText(text)
    .split(/[\s\-–/.,()+&]+/)
    .filter(Boolean);
}

/**
 * Quanto `text` combina com o que foi digitado: cada pedaço digitado precisa ser o
 * começo de uma palavra diferente do texto, em qualquer ordem ("maria s" acha
 * "Maria Silva"; "silva ma" também). Se não der, ainda vale o trecho no meio
 * ("ilva" acha "Silva"), só que lá no fim da lista.
 * Devolve null quando não combina; quanto menor o número, melhor.
 */
export function searchScore(text: string | null | undefined, query: string): number | null {
  if (!text) return null;
  const q = normalizeText(query);
  if (!q) return 0;
  const full = normalizeText(text);
  if (full.startsWith(q)) return full === q ? 0 : 1;

  const tokens = q.split(" ");
  const textWords = words(text);
  const used = new Set<number>();
  let inOrder = true;
  let last = -1;
  let first = -1;
  for (const token of tokens) {
    const at = textWords.findIndex((w, i) => !used.has(i) && w.startsWith(token));
    if (at === -1) {
      used.clear();
      break;
    }
    used.add(at);
    if (at < last) inOrder = false;
    if (first === -1) first = at;
    last = at;
  }
  if (used.size === tokens.length) return 10 + (inOrder ? 0 : 20) + first;

  const inside = full.indexOf(q);
  return inside === -1 ? null : 100 + inside;
}

/** Melhor nota entre vários campos (nome, e-mail, código...). */
export function bestScore(query: string, ...fields: (string | null | undefined)[]): number | null {
  let best: number | null = null;
  for (const f of fields) {
    const s = searchScore(f, query);
    if (s != null && (best == null || s < best)) best = s;
  }
  return best;
}

export function matchesSearch(query: string, ...fields: (string | null | undefined)[]): boolean {
  return bestScore(query, ...fields) != null;
}

/**
 * Filtra e ordena do mais parecido para o menos. Empate mantém a ordem original.
 * Sem nada digitado, devolve a lista como veio.
 */
export function rankBySearch<T>(
  items: T[],
  query: string,
  score: (item: T, query: string) => number | null,
  limit?: number
): T[] {
  if (!normalizeText(query)) return limit == null ? items : items.slice(0, limit);
  const ranked = items
    .map((item, index) => ({ item, index, s: score(item, query) }))
    .filter((r): r is { item: T; index: number; s: number } => r.s != null)
    .sort((a, b) => a.s - b.s || a.index - b.index)
    .map((r) => r.item);
  return limit == null ? ranked : ranked.slice(0, limit);
}
