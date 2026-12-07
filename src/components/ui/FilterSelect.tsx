"use client";

import { useMemo } from "react";
import { SelectMenu } from "@/components/ui/SelectMenu";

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
  triggerClassName?: string;
  "aria-label"?: string;
}

/** Seletor das barras de filtro: opção "todos" no topo e destaque quando há filtro escolhido. */
export function FilterSelect({ value, onChange, options, allLabel, title, className, triggerClassName, "aria-label": ariaLabel }: FilterSelectProps) {
  const all = useMemo(() => [{ value: "", label: allLabel }, ...options], [allLabel, options]);
  return (
    <SelectMenu
      value={value}
      options={all}
      onPick={onChange}
      title={title}
      aria-label={ariaLabel}
      highlightWhenSet
      className={className}
      triggerClassName={triggerClassName ?? "px-3.5 py-2"}
    />
  );
}
