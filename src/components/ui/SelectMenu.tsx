"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { bestScore, rankBySearch } from "@/lib/utils/search";

export interface MenuOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectMenuProps {
  id?: string;
  value: string;
  options: MenuOption[];
  onPick: (value: string) => void;
  /** Título do painel no celular. Sem ele, usa o <label for=id> ou o aria-label. */
  title?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  /** Destaca o campo quando há algo escolhido (filtros). */
  highlightWhenSet?: boolean;
  /** Chamado ao fechar, para quem precisa do "blur" (react-hook-form). */
  onClose?: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  children?: ReactNode;
}

const SEARCH_FROM = 8;
const MOBILE_QUERY = "(max-width: 639px)";
const EASE = [0.22, 1, 0.36, 1] as const;
const MENU_MAX_HEIGHT = 320;

interface Place {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  up: boolean;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref) (ref as React.MutableRefObject<T | null>).current = value;
}

/**
 * Lista de escolha do painel. No computador abre um menu animado preso ao campo (num
 * portal, para não ser cortado por modal com rolagem; vira para cima se não couber);
 * no celular sobe um painel do rodapé. Com muitas opções ganha busca.
 */
export function SelectMenu({
  id,
  value,
  options,
  onPick,
  title,
  placeholder = "Selecione...",
  disabled,
  className,
  triggerClassName,
  highlightWhenSet,
  onClose,
  buttonRef: externalButtonRef,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  children,
}: SelectMenuProps) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const reduceMotion = useReducedMotion();
  const dragControls = useDragControls();
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const [sheetTitle, setSheetTitle] = useState("Escolha");
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const withSearch = options.length >= SEARCH_FROM;
  const matches = useMemo(
    () => (query.trim() ? rankBySearch(options, query, (o, q) => bestScore(q, o.label)) : options),
    [options, query]
  );
  const selected = options.find((o) => o.value === value) ?? null;

  function measure() {
    const box = buttonRef.current?.getBoundingClientRect();
    if (!box) return;
    const below = window.innerHeight - box.bottom;
    const up = below < Math.min(MENU_MAX_HEIGHT, 260) && box.top > below;
    const width = Math.min(Math.max(box.width, 240), window.innerWidth - 16);
    const left = Math.min(Math.max(8, box.left), window.innerWidth - width - 8);
    setPlace(up ? { left, width, bottom: window.innerHeight - box.top + 6, up } : { left, width, top: box.bottom + 6, up });
  }

  function openMenu() {
    if (disabled) return;
    const isSheet = window.matchMedia(MOBILE_QUERY).matches;
    setSheet(isSheet);
    if (!isSheet) measure();
    const label = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent?.trim() : "";
    setSheetTitle(title ?? (label || ariaLabel || "Escolha"));
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }

  function close(focusButton = true) {
    setOpen(false);
    onClose?.();
    if (focusButton) buttonRef.current?.focus({ preventScroll: true });
  }

  function pick(option: MenuOption) {
    if (option.disabled) return;
    if (option.value !== value) onPick(option.value);
    close();
  }

  useEffect(() => {
    if (!open || sheet) return;
    function onDown(e: PointerEvent) {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !panelRef.current?.contains(target)) close(false);
    }
    function onMove(e: Event) {
      if (panelRef.current?.contains(e.target as Node)) return;
      measure();
    }
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  function step(from: number, dir: 1 | -1) {
    for (let i = from + dir; i >= 0 && i < matches.length; i += dir) if (!matches[i].disabled) return i;
    return from;
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => step(a, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => step(a, -1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(step(-1, 1));
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(step(matches.length, -1));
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
      const hit = order.find((o) => !o.disabled && o.label.toLowerCase().startsWith(letter));
      if (hit) setActive(matches.indexOf(hit));
    }
  }

  const list = (
    <ul id={listId} role="listbox" aria-label={sheetTitle} className="overscroll-contain">
      {matches.length === 0 ? (
        <li className="px-3 py-3 text-sm text-brand-graphite/70">Nada encontrado.</li>
      ) : (
        matches.map((o, i) => {
          const isSelected = o.value === value;
          return (
            <motion.li
              key={`${o.value}-${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={isSelected}
              aria-disabled={o.disabled || undefined}
              initial={reduceMotion ? false : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: EASE, delay: Math.min(i, 10) * 0.014 }}
              onPointerDown={(e) => e.preventDefault()}
              onPointerEnter={() => !o.disabled && setActive(i)}
              onClick={() => pick(o)}
              className={cn(
                "relative flex cursor-pointer items-center gap-2.5 rounded-lg px-3 text-brand-graphite",
                sheet ? "py-3 text-[15px]" : "py-2 text-sm",
                i === active && !o.disabled && "bg-brand-sage/15",
                isSelected && "font-semibold",
                o.disabled && "cursor-not-allowed opacity-40"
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
      <Search size={14} className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-brand-graphite/70" />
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
        className="w-full rounded-lg border border-transparent bg-brand-cream/60 py-2 pl-8 pr-3 text-base text-brand-graphite outline-none transition placeholder:text-brand-graphite/65 focus:border-brand-moss/50 sm:text-sm"
      />
    </div>
  ) : null;

  const portal =
    typeof document === "undefined"
      ? null
      : createPortal(
          <AnimatePresence>
            {open && !sheet && place ? (
              <motion.div
                ref={panelRef}
                key="menu"
                tabIndex={-1}
                onKeyDown={onKeyDown}
                aria-activedescendant={!withSearch && matches[active] ? `${listId}-${active}` : undefined}
                initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: place.up ? 6 : -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: place.up ? 4 : -4, scale: 0.98 }}
                transition={{ duration: 0.2, ease: EASE }}
                style={{
                  left: place.left,
                  width: place.width,
                  top: place.top,
                  bottom: place.bottom,
                  transformOrigin: place.up ? "bottom center" : "top center",
                }}
                className="fixed z-[200] overflow-hidden rounded-2xl border border-brand-beige bg-white shadow-lift outline-none"
              >
                {search}
                <div className="overflow-y-auto overscroll-contain p-1.5" style={{ maxHeight: MENU_MAX_HEIGHT }}>
                  {list}
                </div>
              </motion.div>
            ) : null}
            {open && sheet ? (
              <div className="fixed inset-0 z-[200]" key="sheet">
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
                  aria-label={sheetTitle}
                  tabIndex={-1}
                  onKeyDown={onKeyDown}
                  aria-activedescendant={!withSearch && matches[active] ? `${listId}-${active}` : undefined}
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
                  <div className="cursor-grab touch-none active:cursor-grabbing" onPointerDown={(e) => dragControls.start(e)}>
                    <div className="flex justify-center pt-2.5">
                      <span className="h-1 w-10 rounded-full bg-brand-graphite/20" />
                    </div>
                    <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-1.5">
                      <p className="min-w-0 truncate font-serif text-lg text-brand-forest">{sheetTitle}</p>
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => close()}
                        aria-label="Fechar"
                        className="grid size-9 shrink-0 place-items-center rounded-full text-brand-graphite/70 transition hover:bg-brand-cream"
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
        );

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      {children}
      <button
        ref={(el) => {
          buttonRef.current = el;
          assignRef(externalButtonRef, el);
        }}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel ? `${ariaLabel}: ${selected?.label ?? placeholder}` : undefined}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            openMenu();
          }
        }}
        className={cn(
          "relative flex w-full items-center gap-2 rounded-xl border border-brand-graphite/55 bg-white px-4 py-3 text-left text-base text-brand-graphite outline-none transition sm:text-sm",
          "hover:border-brand-moss/60 focus-visible:border-brand-moss focus-visible:ring-2 focus-visible:ring-brand-sage/30",
          "disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-brand-beige",
          open && "border-brand-moss ring-2 ring-brand-sage/30",
          highlightWhenSet && value && "border-brand-moss/70 bg-brand-sage/10",
          triggerClassName
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate", (!selected || !selected.value) && "text-brand-graphite/70")}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown
          size={16}
          className={cn("shrink-0 text-brand-graphite/70 transition-transform duration-300", open && "rotate-180 text-brand-moss")}
        />
      </button>
      {portal}
    </div>
  );
}
