"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, Gift, Minus, Package, PenLine, Plus, Scissors, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Textarea, FieldLabel } from "@/components/ui/Field";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { DiscountInput } from "@/components/ui/DiscountInput";
import { PdfButtons } from "@/components/admin/PdfButtons";
import { discountCentsOf, formatPercent, NO_DISCOUNT, type Discount } from "@/lib/utils/discount";
import type { PdfOutput } from "@/lib/pdf/output";
import { SearchSelect } from "@/components/ui/SearchSelect";
import { CustomerPicker } from "@/components/admin/CustomerPicker";
import { listActiveProductsAction } from "@/lib/actions/admin/products";
import { listActiveServicesAction } from "@/lib/actions/admin/services";
import { listCustomersAction } from "@/lib/actions/admin/customers";
import { listServicePackagesAction } from "@/lib/actions/admin/packages";
import { reportFailure } from "@/lib/panel/problems";
import { makeQuotePdf, quoteMessage, quoteSubtotal, quoteTotal, type Quote, type QuoteLine } from "@/lib/quotes/quote";
import { formatBRL } from "@/lib/utils/money";
import { toWhatsAppDigits } from "@/lib/utils/phone";
import { addDaysToDateStr, todayDateStr } from "@/lib/utils/date-format";
import type { Customer, Product, Service, ServicePackage } from "@/types";

let lineSeq = 0;
const newKey = () => `q${++lineSeq}`;

type Adding = "service" | "product" | "package" | null;

/**
 * Orçamento para o cliente: nada é gravado nem sai do estoque. Vira mensagem
 * de WhatsApp (wa.me) ou PDF; para cobrar depois, lança a venda normalmente.
 */
export function QuoteModal({ open, onClose, customerId: initialCustomerId }: { open: boolean; onClose: () => void; customerId?: string | null }) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [packages, setPackages] = useState<ServicePackage[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [lines, setLines] = useState<QuoteLine[]>([]);
  const [discount, setDiscount] = useState<Discount>(NO_DISCOUNT);
  const [validUntil, setValidUntil] = useState("");
  const [notes, setNotes] = useState("");
  const [adding, setAdding] = useState<Adding>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCustomerId(initialCustomerId ?? "");
    setLines([]);
    setDiscount(NO_DISCOUNT);
    setValidUntil(addDaysToDateStr(todayDateStr(), 30));
    setNotes("");
    setAdding(null);
    setError(null);
    setStatus(null);
    listCustomersAction().then(setCustomers);
    listActiveServicesAction().then(setServices);
    listActiveProductsAction().then(setProducts);
    listServicePackagesAction(true).then(setPackages);
  }, [open, initialCustomerId]);

  const customer = customers.find((c) => c.id === customerId) ?? null;
  const quote: Quote = useMemo(() => {
    const base = lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
    return {
      customerName: customer?.fullName ?? null,
      lines,
      discountCents: discountCentsOf(discount, base),
      discountBps: discount.kind === "percent" ? discount.bps : null,
      validUntil: validUntil || null,
      notes,
    };
  }, [customer, lines, discount, validUntil, notes]);
  const discountCents = quote.discountCents;
  const subtotal = quoteSubtotal(quote);
  const total = quoteTotal(quote);

  function add(line: Omit<QuoteLine, "key" | "quantity">) {
    setLines((prev) => {
      const existing = line.refId ? prev.find((l) => l.type === line.type && l.refId === line.refId) : null;
      if (existing) return prev.map((l) => (l === existing ? { ...l, quantity: l.quantity + 1 } : l));
      return [...prev, { ...line, key: newKey(), quantity: 1 }];
    });
    setAdding(null);
    setStatus(null);
  }

  function updateLine(key: string, changes: Partial<QuoteLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...changes } : l)));
    setStatus(null);
  }

  function check(): boolean {
    setError(null);
    if (lines.length === 0) return setError("Adicione ao menos um item."), false;
    if (lines.some((l) => !l.description.trim())) return setError("Descreva o item avulso."), false;
    if (discountCents > subtotal) return setError("O desconto é maior que o valor dos itens."), false;
    return true;
  }

  function sendWhatsApp() {
    if (!check()) return;
    const text = encodeURIComponent(quoteMessage(quote));
    // Sem cliente escolhido, o WhatsApp pergunta para quem mandar.
    const url = customer?.phone ? `https://wa.me/${toWhatsAppDigits(customer.phone)}?text=${text}` : `https://wa.me/?text=${text}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function copyText() {
    if (!check()) return;
    try {
      await navigator.clipboard.writeText(quoteMessage(quote));
      setStatus("Texto copiado. É só colar na conversa.");
    } catch {
      setError("Não consegui copiar. Use o botão do WhatsApp.");
    }
  }

  async function makePdf(output: PdfOutput) {
    if (!check()) return;
    try {
      await makeQuotePdf(quote, output);
      setStatus(output === "download" ? "PDF baixado. Dá para anexar no WhatsApp." : null);
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Montar orçamento" widthClassName="max-w-2xl">
      <div className="space-y-5">
        <p className="rounded-xl bg-brand-cream/60 p-3 text-sm text-brand-graphite/80">
          O orçamento não fica gravado e não mexe no estoque nem no caixa. Se o cliente fechar, lance a venda (ou venda o pacote)
          normalmente.
        </p>

        <div>
          <FieldLabel>Cliente</FieldLabel>
          <CustomerPicker customers={customers} value={customerId} onChange={setCustomerId} emptyLabel="Sem cliente (escolho no WhatsApp)" />
        </div>

        <div>
          <FieldLabel>Itens</FieldLabel>
          {lines.length === 0 ? (
            <p className="rounded-xl border border-dashed border-brand-beige px-4 py-4 text-center text-sm text-brand-graphite/70">
              Nenhum item. Adicione serviços, pacotes e os produtos que vão ser usados.
            </p>
          ) : (
            <ul className="space-y-2" data-cascata>
              {lines.map((line) => (
                <li key={line.key} className="rounded-xl border border-brand-beige p-3">
                  <div className="flex items-start justify-between gap-2">
                    {line.type === "custom" ? (
                      <Input
                        className="!py-2"
                        value={line.description}
                        placeholder="Descrição do item"
                        onChange={(e) => updateLine(line.key, { description: e.target.value })}
                      />
                    ) : (
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 text-sm font-medium text-brand-graphite">
                          {line.type === "product" ? (
                            <Package size={15} className="shrink-0 text-brand-moss" />
                          ) : line.type === "package" ? (
                            <Gift size={15} className="shrink-0 text-brand-moss" />
                          ) : (
                            <Scissors size={15} className="shrink-0 text-brand-moss" />
                          )}
                          <span className="truncate">{line.description}</span>
                        </p>
                        {line.type === "package" && line.sessions ? (
                          <p className="ml-6 text-xs text-brand-graphite/70">
                            {line.detail} · {formatBRL(Math.round(line.unitPriceCents / line.sessions))} por sessão
                          </p>
                        ) : null}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                      className="-m-1 shrink-0 rounded-lg p-1.5 text-brand-graphite/70 hover:text-red-600"
                      aria-label={`Remover ${line.description || "item"}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <div className="flex items-center rounded-full border border-brand-beige">
                      <button
                        type="button"
                        onClick={() => line.quantity > 1 && updateLine(line.key, { quantity: line.quantity - 1 })}
                        className="p-2 text-brand-graphite/70"
                        aria-label="Diminuir"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="w-6 text-center text-sm tabular-nums">{line.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateLine(line.key, { quantity: line.quantity + 1 })}
                        className="p-2 text-brand-graphite/70"
                        aria-label="Aumentar"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                    <div className="w-36">
                      <MoneyInput
                        className="!py-2"
                        aria-label="Valor unitário"
                        value={line.unitPriceCents}
                        onChange={(v) => updateLine(line.key, { unitPriceCents: v ?? 0 })}
                      />
                    </div>
                    <span className="ml-auto text-sm font-semibold tabular-nums text-brand-graphite">
                      {formatBRL(line.unitPriceCents * line.quantity)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {adding ? (
            <div className="mt-3 flex gap-2">
              <SearchSelect
                className="flex-1"
                autoFocus
                value=""
                onChange={(id) => {
                  if (adding === "service") {
                    const s = services.find((x) => x.id === id);
                    if (s) add({ type: "service", refId: s.id, description: s.name, detail: null, sessions: null, unitPriceCents: s.priceCents ?? 0 });
                  } else if (adding === "product") {
                    const p = products.find((x) => x.id === id);
                    if (p) add({ type: "product", refId: p.id, description: p.name, detail: null, sessions: null, unitPriceCents: p.priceCents });
                  } else {
                    const p = packages.find((x) => x.id === id);
                    if (p)
                      add({
                        type: "package",
                        refId: p.id,
                        description: p.name,
                        detail: `${p.sessions} ${p.sessions === 1 ? "sessão" : "sessões"} de ${p.serviceName}`,
                        sessions: p.sessions,
                        unitPriceCents: p.priceCents,
                      });
                  }
                }}
                placeholder={adding === "service" ? "Buscar serviço" : adding === "product" ? "Buscar produto" : "Buscar pacote"}
                emptyText="Nada encontrado."
                options={
                  adding === "service"
                    ? services.map((s) => ({ value: s.id, label: s.name, hint: s.priceCents != null ? formatBRL(s.priceCents) : undefined }))
                    : adding === "product"
                      ? products.map((p) => ({ value: p.id, label: p.name, hint: formatBRL(p.priceCents) }))
                      : packages.map((p) => ({ value: p.id, label: p.name, hint: `${p.sessions}x · ${formatBRL(p.priceCents)}` }))
                }
              />
              <Button type="button" variant="ghost" onClick={() => setAdding(null)}>
                Cancelar
              </Button>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="secondary" className="!px-3 !py-2 text-xs" onClick={() => setAdding("service")}>
                <Scissors size={14} /> Serviço
              </Button>
              <Button type="button" variant="secondary" className="!px-3 !py-2 text-xs" onClick={() => setAdding("package")}>
                <Gift size={14} /> Pacote
              </Button>
              <Button type="button" variant="secondary" className="!px-3 !py-2 text-xs" onClick={() => setAdding("product")}>
                <Package size={14} /> Produto
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="!px-3 !py-2 text-xs"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { key: newKey(), type: "custom", refId: null, description: "", detail: null, sessions: null, unitPriceCents: 0, quantity: 1 },
                  ])
                }
              >
                <PenLine size={14} /> Item avulso
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="quote-discount">Desconto</FieldLabel>
            <DiscountInput id="quote-discount" value={discount} onChange={setDiscount} baseCents={subtotal} />
          </div>
          <div>
            <FieldLabel htmlFor="quote-valid">Válido até</FieldLabel>
            <Input id="quote-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          </div>
        </div>

        <div className="rounded-xl bg-brand-cream/60 p-4">
          <div className="flex justify-between text-sm text-brand-graphite/70">
            <span>Itens</span>
            <span className="tabular-nums">{formatBRL(subtotal)}</span>
          </div>
          {discountCents > 0 ? (
            <div className="flex justify-between text-sm text-brand-graphite/70">
              <span>Desconto{discount.kind === "percent" ? ` (${formatPercent(discount.bps)})` : ""}</span>
              <span className="tabular-nums">− {formatBRL(discountCents)}</span>
            </div>
          ) : null}
          <div className="mt-1 flex items-baseline justify-between">
            <span className="font-serif text-lg text-brand-forest">Total</span>
            <span className="font-serif text-2xl tabular-nums text-brand-forest">{formatBRL(total)}</span>
          </div>
        </div>

        <div>
          <FieldLabel htmlFor="quote-notes">Observações para o cliente (opcional)</FieldLabel>
          <Textarea
            id="quote-notes"
            rows={2}
            className="!min-h-0"
            placeholder="Ex.: sessões a cada 15 dias; pagamento em até 3x no cartão."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        {status ? (
          <p role="status" className="text-sm text-brand-moss">
            {status}
          </p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Fechar
          </Button>
          <Button type="button" variant="secondary" onClick={copyText}>
            <Copy size={16} /> Copiar texto
          </Button>
          <PdfButtons onMake={makePdf} />
          <Button type="button" onClick={sendWhatsApp}>
            Enviar no WhatsApp
          </Button>
        </div>
      </div>
    </Modal>
  );
}
