"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

export type FilterItemState = "idle" | "enter" | "leave";

export interface FilterEntry<T> {
  item: T;
  key: string;
  state: FilterItemState;
}

const LEAVE_MS = 420;
const SLIDE_MS = 380;

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Recoloca quem está saindo logo depois do vizinho de cima que ficou, para não pular de lugar. */
function merge<T>(previous: FilterEntry<T>[], next: FilterEntry<T>[]): FilterEntry<T>[] {
  const nextKeys = new Set(next.map((e) => e.key));
  const after = new Map<string | null, FilterEntry<T>[]>();
  let anchor: string | null = null;
  for (const entry of previous) {
    if (nextKeys.has(entry.key)) anchor = entry.key;
    else after.set(anchor, [...(after.get(anchor) ?? []), { ...entry, state: "leave" }]);
  }
  const result = [...(after.get(null) ?? [])];
  for (const entry of next) result.push(entry, ...(after.get(entry.key) ?? []));
  return result;
}

/**
 * Lista que anima ao filtrar: quem sai do filtro pisca e some (`leave`), e quem fica
 * desliza para o lugar dos que saíram (FLIP). Quem volta entra com `enter`.
 * Cada container recebe `data-filtro={group}` e cada item `data-fkey={key}` e a classe
 * de `filterItemClass(state)`; pode haver mais de um container (lista do celular e tabela).
 */
export function useFilterTransition<T>(items: T[], keyOf: (item: T) => string) {
  const group = useId();
  const [rendered, setRendered] = useState<FilterEntry<T>[]>(() =>
    items.map((item) => ({ item, key: keyOf(item), state: "idle" }))
  );
  const renderedRef = useRef(rendered);
  renderedRef.current = rendered;
  const firstRects = useRef<Map<string, DOMRect> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const mounted = useRef(false);

  function nodes() {
    return Array.from(document.querySelectorAll<HTMLElement>(`[data-filtro="${CSS.escape(group)}"] > [data-fkey]`)).filter(
      (el) => el.offsetParent !== null
    );
  }

  useLayoutEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const previous = renderedRef.current;
    const staying = previous.filter((e) => e.state !== "leave");
    if (staying.length === items.length && staying.every((e, i) => e.item === items[i])) return;
    const previousState = new Map(previous.map((e) => [e.key, e.state]));
    const fresh = previous.length === 0 || reducedMotion();
    const next: FilterEntry<T>[] = items.map((item) => {
      const key = keyOf(item);
      const old = previousState.get(key);
      const state: FilterItemState = fresh ? "idle" : old === undefined || old === "leave" ? "enter" : old;
      return { item, key, state };
    });

    clearTimeout(timer.current);
    if (fresh) {
      setRendered(next);
      return;
    }
    const merged = merge(previous, next);
    setRendered(merged);
    if (!merged.some((e) => e.state === "leave")) return;

    timer.current = setTimeout(() => {
      firstRects.current = new Map(nodes().map((el) => [el.dataset.fkey!, el.getBoundingClientRect()]));
      setRendered((current) => current.filter((e) => e.state !== "leave"));
    }, LEAVE_MS);
    // keyOf costuma ser uma arrow nova a cada render; a lista é o que importa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  useLayoutEffect(() => {
    const first = firstRects.current;
    if (!first) return;
    firstRects.current = null;
    for (const el of nodes()) {
      const before = first.get(el.dataset.fkey!);
      if (!before) continue;
      const dy = before.top - el.getBoundingClientRect().top;
      const dx = before.left - el.getBoundingClientRect().left;
      if (Math.abs(dy) < 1 && Math.abs(dx) < 1) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: SLIDE_MS,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendered]);

  useEffect(() => () => clearTimeout(timer.current), []);

  return { group, entries: rendered };
}

export function filterItemClass(state: FilterItemState) {
  return state === "leave" ? "filtro-sai" : state === "enter" ? "filtro-entra" : undefined;
}
