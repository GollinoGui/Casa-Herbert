"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { bestScore, rankBySearch } from "@/lib/utils/search";

export interface SearchSelectOption {
  value: string;
  label: string;
  /** Texto menor à direita (duração, preço, estoque). */
  hint?: string;
  /** Busca também por isto (código de barras, marca...). */
  keywords?: string;
  disabled?: boolean;
}

interface SearchSelectProps {
  id?: string;
  options: SearchSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
  /** Mostra "nenhum" como primeira opção, com este rótulo. */
  noneLabel?: string;
  className?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  "aria-label"?: string;
}

/**
 * Lista de escolha em que se digita para filtrar: "hidra cap" acha "Hidratação Capilar".
 * Teclado: setas, Enter escolhe, Esc fecha.
 */
export function SearchSelect({
  id,
  options,
  value,
  onChange,
  placeholder = "Selecione...",
  emptyText = "Nada encontrado.",
  noneLabel,
  className,
  disabled,
  autoFocus,
  "aria-label": ariaLabel,
}: SearchSelectProps) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const selected = options.find((o) => o.value === value) ?? null;

  const matches = useMemo(() => {
    const ranked = rankBySearch(options, query, (o, q) => bestScore(q, o.label, o.keywords));
    return noneLabel && !query.trim() ? [{ value: "", label: noneLabel }, ...ranked] : ranked;
  }, [options, query, noneLabel]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) close();
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, open, listId]);

  function close() {
    setOpen(false);
    setQuery("");
  }

  function pick(option: SearchSelectOption) {
    if (option.disabled) return;
    onChange(option.value);
    close();
    inputRef.current?.blur();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, matches.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      if (!open) return;
      e.preventDefault();
      const option = matches[active];
      if (option) pick(option);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      close();
    }
  }

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-graphite/70" />
      <input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        disabled={disabled}
        autoFocus={autoFocus}
        value={open ? query : selected?.label ?? ""}
        placeholder={open && selected ? selected.label : placeholder}
        onFocus={() => {
          setOpen(true);
          setActive(0);
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className="w-full cursor-pointer rounded-xl border border-brand-graphite/55 bg-white py-3 pl-9 pr-9 text-base text-brand-graphite outline-none transition placeholder:text-brand-graphite/65 focus:cursor-text focus:border-brand-moss focus:ring-2 focus:ring-brand-sage/30 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
      />
      <ChevronDown
        size={16}
        className={cn(
          "pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-brand-graphite/70 transition-transform",
          open && "rotate-180"
        )}
      />
      {open ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto overscroll-contain rounded-xl border border-brand-beige bg-white py-1 shadow-lg"
        >
          {matches.length === 0 ? (
            <li className="px-4 py-2.5 text-sm text-brand-graphite/70">{emptyText}</li>
          ) : (
            matches.map((o, i) => (
              <li
                key={o.value || "__none"}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled || undefined}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                onPointerEnter={() => setActive(i)}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-sm",
                  i === active && "bg-brand-cream",
                  o.value === value && "font-semibold",
                  o.disabled && "cursor-not-allowed opacity-40"
                )}
              >
                <span className="min-w-0 truncate text-brand-graphite">{o.label}</span>
                {o.hint ? <span className="shrink-0 text-xs tabular-nums text-brand-graphite/70">{o.hint}</span> : null}
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
