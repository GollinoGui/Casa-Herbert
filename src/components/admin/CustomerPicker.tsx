"use client";

import { reportFailure } from "@/lib/panel/problems";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search } from "lucide-react";
import { Input, NameInput, PhoneInput } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { saveCustomerAction } from "@/lib/actions/admin/customers";
import { SharedPhonePrompt } from "@/components/admin/SharedPhonePrompt";
import { canonicalPhone, formatPhoneDisplay } from "@/lib/utils/phone";
import { searchCustomers } from "@/lib/utils/customer-search";
import type { Customer } from "@/types";

interface CustomerPickerProps {
  customers: Customer[];
  value: string; // "" = nenhum
  onChange: (customerId: string) => void;
  emptyLabel?: string;
}

export function CustomerPicker({ customers: listed, value, onChange, emptyLabel = "Sem cliente identificado" }: CustomerPickerProps) {
  const [query, setQuery] = useState("");
  // Cadastrados aqui mesmo: entram antes de a lista vinda do servidor atualizar.
  const [created, setCreated] = useState<Customer[]>([]);
  const [creating, setCreating] = useState(false);
  const customers = useMemo(
    () => [...listed, ...created.filter((c) => !listed.some((l) => l.id === c.id))],
    [listed, created]
  );
  const selected = customers.find((c) => c.id === value) ?? null;
  const matches = useMemo(() => searchCustomers(customers, query, 6), [customers, query]);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-moss/40 bg-brand-cream/50 px-4 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-brand-graphite">{selected.fullName}</p>
          <p className="text-xs text-brand-graphite/70">{formatPhoneDisplay(selected.phone)}</p>
        </div>
        <button type="button" onClick={() => onChange("")} className="shrink-0 text-xs font-medium text-brand-moss hover:underline">
          Trocar
        </button>
      </div>
    );
  }

  if (creating) {
    return (
      <QuickCreate
        prefill={query}
        onCancel={() => setCreating(false)}
        onCreated={(customer) => {
          setCreated((all) => [...all, customer]);
          setCreating(false);
          setQuery("");
          onChange(customer.id);
        }}
      />
    );
  }

  return (
    <div>
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-graphite/70" />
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
        <ul className="mt-2 max-h-52 overflow-y-auto overscroll-contain rounded-xl border border-brand-beige">
          {matches.length === 0 ? (
            <li className="px-4 py-3 text-sm text-brand-graphite/70">
              {customers.length === 0
                ? "Ainda não há clientes cadastrados."
                : "Nenhum cliente com esse nome ou telefone. Confira se digitou certo ou cadastre abaixo."}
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
                  <span className="shrink-0 text-xs text-brand-graphite/70">{formatPhoneDisplay(c.phone)}</span>
                </button>
              </li>
            ))
          )}
          <li className="border-t border-brand-beige">
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-brand-forest hover:bg-brand-cream"
            >
              <Plus size={15} className="shrink-0" />
              <span className="truncate">Cadastrar “{query.trim()}” como cliente nova</span>
            </button>
          </li>
        </ul>
      ) : (
        <p className="mt-1.5 text-xs text-brand-graphite/70">
          Basta o começo do nome (ex.: &quot;mari&quot;) ou parte do telefone. {emptyLabel} se não escolher ninguém.
        </p>
      )}
    </div>
  );
}

/** Sem <form>: o seletor fica dentro do formulário da venda, e form dentro de form não vale. */
function QuickCreate({
  prefill,
  onCancel,
  onCreated,
}: {
  prefill: string;
  onCancel: () => void;
  onCreated: (customer: Customer) => void;
}) {
  const router = useRouter();
  const typedPhone = /\d/.test(prefill) && !/[a-z]/i.test(prefill);
  const [fullName, setFullName] = useState(typedPhone ? "" : prefill.trim());
  const [phone, setPhone] = useState(typedPhone ? prefill.trim() : "");
  const [error, setError] = useState<string | null>(null);
  const [phoneOwner, setPhoneOwner] = useState<{ fullName: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(sharePhone = false) {
    setSaving(true);
    try {
      setError(null);
      const result = await saveCustomerAction(null, { fullName, phone, email: "", sharePhone });
      if (!result.ok) {
        if (result.phoneOwner) setPhoneOwner(result.phoneOwner);
        else setError(result.error);
        return;
      }
      onCreated(result.customer);
      router.refresh();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSaving(false);
    }
  }

  function onEnter(e: React.KeyboardEvent) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (!saving && !phoneOwner) save();
  }

  return (
    <div className="space-y-3 rounded-xl border border-brand-moss/40 bg-brand-cream/40 p-3">
      <p className="text-sm font-medium text-brand-graphite">Cadastrar cliente nova</p>
      <NameInput
        value={fullName}
        onChange={(e) => setFullName(e.target.value)}
        onKeyDown={onEnter}
        placeholder="Nome completo"
        aria-label="Nome completo"
        autoFocus={!typedPhone}
      />
      <PhoneInput
        value={phone}
        onChange={(e) => {
          setPhone(e.target.value);
          setPhoneOwner(null);
        }}
        onKeyDown={onEnter}
        placeholder="WhatsApp com DDD"
        aria-label="WhatsApp com DDD"
        autoFocus={typedPhone}
      />
      {phoneOwner ? (
        <SharedPhonePrompt
          ownerName={phoneOwner.fullName}
          saving={saving}
          onConfirm={() => save(true)}
          onCancel={() => setPhoneOwner(null)}
        />
      ) : null}
      <p className="text-xs text-brand-graphite/70">E-mail e aniversário dá para completar depois, em Clientes.</p>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" className="!px-3 !py-2" onClick={onCancel}>
          Voltar
        </Button>
        <Button type="button" className="!px-3 !py-2" onClick={() => save()} disabled={saving || !!phoneOwner}>
          {saving ? "Salvando..." : "Cadastrar e escolher"}
        </Button>
      </div>
    </div>
  );
}
