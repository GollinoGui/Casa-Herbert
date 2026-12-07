"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { bestScore, rankBySearch } from "@/lib/utils/search";

export interface FilterSelectOption {
  value: string;
  label: string;
}

interface FilterSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: FilterSelectOption[];
  /** Rótulo da opção vazia ("Todos", "Todos os serviços"). */
  allLabel: string;
  /** Título do painel no celular. */
  title?: string;
  className?: string;
  "aria-label"?: string;
}

const SEARCH_FROM = 8;
const MOBILE_QUERY = "(max-width: 639px)";
const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Seletor dos filtros: no computador abre um menu animado embaixo (ou em cima, se
 * não couber); no celular sobe um painel do rodapé, com área de toque maior.
 * Com muitas opções ganha um campo de busca.
 */
export function FilterSelect({ value, onChange, options, allLabel, title, className, "aria-label": ariaLabel }: FilterSelectProps) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const reduceMotion = useReducedMotion();
  const dragControls = useDragControls();
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const all = useMemo(() => [{ value: "", label: allLabel }, ...options], [allLabel, options]);
  const withSearch = options.length >= SEARCH_FROM;
  const matches = useMemo(() => {
    if (!query.trim()) return all;
    return rankBySearch(options, query, (o, q) => bestScore(q, o.label));
  }, [all, options, query]);
  const selected = all.find((o) => o.value === value) ?? all[0];

  function openMenu() {
    const isSheet = window.matchMedia(MOBILE_QUERY).matches;
    setSheet(isSheet);
    if (!isSheet && buttonRef.current) {
      const box = buttonRef.current.getBoundingClientRect();
      setDropUp(window.innerHeight - box.bottom < 300 && box.top > window.innerHeight - box.bottom);
    }
    setQuery("");
    setActive(Math.max(0, all.findIndex((o) => o.value === value)));
    setOpen(true);
  }

  function close(focusButton = true) {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus({ preventScroll: true });
  }

  function pick(option: FilterSelectOption) {
    if (option.value !== value) onChange(option.value);
    close();
  }

  useEffect(() => {
    if (!open || sheet) return;
    function onDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, sheet]);

  useEffect(() => {
    if (!open || !sheet) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open, sheet]);

  useLayoutEffect(() => {
    if (!open) return;
    if (withSearch && !sheet) searchRef.current?.focus({ preventScroll: true });
    else panelRef.current?.focus({ preventScroll: true });
  }, [open, withSearch, sheet]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, open, listId]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, matches.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(matches.length - 1);
    } else if (e.key === "Enter" || (e.key === " " && !withSearch)) {
      e.preventDefault();
      const option = matches[active];
      if (option) pick(option);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      close(false);
    } else if (!withSearch && e.key.length === 1) {
      const letter = e.key.toLowerCase();
      const start = active + 1;
      const order = [...matches.slice(start), ...matches.slice(0, start)];
      const hit = order.find((o) => o.label.toLowerCase().startsWith(letter));
      if (hit) setActive(matches.indexOf(hit));
    }
  }

  const list = (
    <ul id={listId} role="listbox" aria-label={ariaLabel ?? title} className="filtro-opcoes overscroll-contain">
      {matches.length === 0 ? (
        <li className="px-3 py-3 text-sm text-brand-graphite/50">Nada encontrado.</li>
      ) : (
        matches.map((o, i) => {
          const isSelected = o.value === value;
          return (
            <motion.li
              key={o.value || "__todos"}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={isSelected}
              initial={reduceMotion ? false : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: EASE, delay: Math.min(i, 10) * 0.014 }}
              onPointerDown={(e) => e.preventDefault()}
              onPointerEnter={() => setActive(i)}
              onClick={() => pick(o)}
              className={cn(
                "relative flex cursor-pointer items-center gap-2.5 rounded-lg px-3 text-brand-graphite",
                sheet ? "py-3 text-[15px]" : "py-2 text-sm",
                i === active && "bg-brand-sage/15",
                isSelected && "font-semibold"
              )}
            >
              <span
                className={cn(
                  "grid size-4 shrink-0 place-items-center rounded-full transition",
                  isSelected ? "bg-brand-forest text-brand-ink" : "text-transparent"
                )}
              >
                <Check size={11} strokeWidth={3} />
              </span>
              <span className={cn("min-w-0 leading-snug", !o.value && "text-brand-graphite/70")}>{o.label}</span>
            </motion.li>
          );
        })
      )}
    </ul>
  );

  const search = withSearch ? (
    <div className="relative border-b border-brand-beige/80 p-2">
      <Search size={14} className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-brand-graphite/40" />
      <input
        ref={searchRef}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        placeholder="Procurar..."
        aria-label="Procurar na lista"
        aria-controls={listId}
        aria-activedescendant={matches[active] ? `${listId}-${active}` : undefined}
        className="w-full rounded-lg border border-transparent bg-brand-cream/60 py-2 pl-8 pr-3 text-base text-brand-graphite outline-none transition placeholder:text-brand-graphite/40 focus:border-brand-moss/50 sm:text-sm"
      />
    </div>
  ) : null;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel ? `${ariaLabel}: ${selected.label}` : undefined}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            openMenu();
          }
        }}
        className={cn(
          "group flex w-full items-center gap-2 rounded-xl border bg-white px-3.5 py-2 text-left text-base text-brand-graphite outline-none transition sm:text-sm",
          "hover:border-brand-moss/60 focus-visible:border-brand-moss focus-visible:ring-2 focus-visible:ring-brand-sage/30",
          open ? "border-brand-moss ring-2 ring-brand-sage/30" : "border-brand-beige",
          value && "border-brand-moss/70 bg-brand-sage/10"
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate", !value && "text-brand-graphite/70")}>{selected.label}</span>
        <ChevronDown
          size={16}
          className={cn("shrink-0 text-brand-graphite/45 transition-transform duration-300", open && "rotate-180 text-brand-moss")}
        />
      </button>

      <AnimatePresence>
        {open && !sheet ? (
          <motion.div
            ref={panelRef}
            key="menu"
            tabIndex={-1}
            onKeyDown={onKeyDown}
            aria-activedescendant={!withSearch && matches[active] ? `${listId}-${active}` : undefined}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: dropUp ? 6 : -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: dropUp ? 4 : -4, scale: 0.98 }}
            transition={{ duration: 0.2, ease: EASE }}
            style={{ transformOrigin: dropUp ? "bottom center" : "top center" }}
            className={cn(
              "absolute left-0 z-40 w-full min-w-[15rem] max-w-[min(26rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-brand-beige bg-white shadow-lift outline-none",
              dropUp ? "bottom-full mb-1.5" : "top-full mt-1.5"
            )}
          >
            {search}
            <div className="max-h-72 overflow-y-auto overscroll-contain p-1.5">{list}</div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {typeof document !== "undefined"
        ? createPortal(
            <AnimatePresence>
              {open && sheet ? (
                <div className="fixed inset-0 z-[70]" key="sheet">
                  <motion.div
                    aria-hidden="true"
                    className="absolute inset-0 bg-brand-graphite/40 backdrop-blur-[2px]"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    onClick={() => close()}
                  />
                  <motion.div
                    ref={panelRef}
                    role="dialog"
                    aria-modal="true"
                    aria-label={title ?? ariaLabel}
                    tabIndex={-1}
                    onKeyDown={onKeyDown}
                    initial={reduceMotion ? { opacity: 0 } : { y: "100%" }}
                    animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
                    exit={reduceMotion ? { opacity: 0 } : { y: "100%" }}
                    transition={{ duration: 0.32, ease: EASE }}
                    drag={reduceMotion ? false : "y"}
                    dragListener={false}
                    dragControls={dragControls}
                    dragConstraints={{ top: 0, bottom: 0 }}
                    dragElastic={{ top: 0, bottom: 0.6 }}
                    onDragEnd={(_, info) => {
                      if (info.offset.y > 90 || info.velocity.y > 500) close();
                    }}
                    className="absolute inset-x-0 bottom-0 flex max-h-[80dvh] flex-col rounded-t-3xl border-t border-brand-beige bg-white pb-[env(safe-area-inset-bottom)] shadow-lift outline-none"
                  >
                    <div
                      className="cursor-grab touch-none active:cursor-grabbing"
                      onPointerDown={(e) => dragControls.start(e)}
                    >
                      <div className="flex justify-center pt-2.5">
                        <span className="h-1 w-10 rounded-full bg-brand-graphite/20" />
                      </div>
                      <div className="flex items-center justify-between px-4 pb-2 pt-1.5">
                        <p className="font-serif text-lg text-brand-forest">{title ?? ariaLabel ?? "Escolha"}</p>
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => close()}
                          aria-label="Fechar"
                          className="grid size-9 place-items-center rounded-full text-brand-graphite/60 transition hover:bg-brand-cream"
                        >
                          <X size={18} />
                        </button>
                      </div>
                    </div>
                    {search}
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3 pt-1">{list}</div>
                  </motion.div>
                </div>
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}
    </div>
  );
}
