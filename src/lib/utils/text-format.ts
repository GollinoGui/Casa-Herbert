/** E-mail como deve ser gravado: sem espaços e em minúsculas. */
export function formatEmailInput(raw: string): string {
  return raw.replace(/\s+/g, "").toLowerCase();
}

const LOWERCASE_PARTICLES = new Set(["da", "das", "de", "do", "dos", "e"]);

/**
 * "maria DA silva" → "Maria da Silva". Só mexe quando o nome veio todo em
 * minúsculas ou todo em maiúsculas: quem digitou "McDonald" ou "DiCaprio" sabe o que quis.
 */
export function formatPersonName(raw: string): string {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name !== name.toLowerCase() && name !== name.toUpperCase()) return name;
  return name
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && LOWERCASE_PARTICLES.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}
