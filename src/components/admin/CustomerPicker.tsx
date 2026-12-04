"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/Field";
import { canonicalPhone, formatPhoneDisplay } from "@/lib/utils/phone";
import { searchCustomers } from "@/lib/utils/customer-search";
import type { Customer } from "@/types";

interface CustomerPickerProps {
  customers: Customer[];
  value: string; // "" = nenhum
  onChange: (customerId: string) => void;
  emptyLabel?: string;
}

export function CustomerPicker({ customers, value, onChange, emptyLabel = "Sem cliente identificado" }: CustomerPickerProps) {
  const [query, setQuery] = useState("");
  const selected = customers.find((c) => c.id === value) ?? null;
  const matches = useMemo(() => searchCustomers(customers, query, 6), [customers, query]);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-moss/40 bg-brand-cream/50 px-4 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-brand-graphite">{selected.fullName}</p>
          <p className="text-xs text-brand-graphite/60">{formatPhoneDisplay(selected.phone)}</p>
        </div>
        <button type="button" onClick={() => onChange("")} className="shrink-0 text-xs font-medium text-brand-moss hover:underline">
          Trocar
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-graphite/40" />
        <Input
          value={query}
          onChange={(e) => {
            const value = e.target.value;
            setQuery(value);
            // Telefone completo de alguém já cadastrado: escolhe direto, sem precisar clicar.
            const phone = canonicalPhone(value);
            if (/[a-z]/i.test(value) || phone.length < 10) return;
            const same = customers.filter((c) => c.normalizedPhone === phone);
            if (same.length === 1) {
              onChange(same[0].id);
              setQuery("");
            }
          }}
          onKeyDown={(e) => {
            // Enter escolhe o primeiro da lista em vez de enviar o formulário em volta.
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (matches[0] && query.trim()) {
              onChange(matches[0].id);
              setQuery("");
            }
          }}
          placeholder="Digite o nome ou o telefone"
          aria-label="Buscar cliente"
          className="pl-9"
        />
      </div>
      {query ? (
        <ul className="mt-2 max-h-44 overflow-y-auto overscroll-contain rounded-xl border border-brand-beige">
          {matches.length === 0 ? (
            <li className="px-4 py-3 text-sm text-brand-graphite/70">
              {customers.length === 0
                ? "A lista de clientes está vazia. Se já existem clientes, atualize a página (F5)."
                : "Nenhum cliente com esse nome ou telefone. Confira se digitou certo ou tente só as primeiras letras."}
            </li>
          ) : (
            matches.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(c.id);
                    setQuery("");
                  }}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-brand-cream"
                >
                  <span className="truncate font-medium text-brand-graphite">{c.fullName}</span>
                  <span className="shrink-0 text-xs text-brand-graphite/60">{formatPhoneDisplay(c.phone)}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : (
        <p className="mt-1.5 text-xs text-brand-graphite/60">
          Basta o começo do nome (ex.: &quot;mari&quot;) ou parte do telefone. {emptyLabel} se não escolher ninguém.
        </p>
      )}
    </div>
  );
}
