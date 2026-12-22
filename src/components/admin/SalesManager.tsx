"use client";

import { reportFailure } from "@/lib/panel/problems";
import { filterItemClass, useFilterTransition } from "@/lib/hooks/useFilterTransition";
import { cn } from "@/lib/utils/cn";
import { EmptyState } from "@/components/admin/EmptyState";
import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Ban, FileText, HandCoins, Layers, MessageCircle, PencilLine, Plus, ReceiptText } from "lucide-react";
import { OPEN_ACTION_EVENT, type PanelActionId } from "@/lib/panel/tasks";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Textarea, FieldLabel } from "@/components/ui/Field";
import { FilterBar } from "@/components/admin/FilterBar";
import { SaleModal } from "@/components/admin/SaleModal";
import { OpenTabsList } from "@/components/admin/OpenTabsList";
import { ReceiptSaleModal } from "@/components/admin/ReceiptSaleModal";
import { ReceivePaymentModal } from "@/components/admin/ReceivePaymentModal";
import { SaleStatusBadge, StatTile } from "@/components/admin/FinanceBadges";
import { cancelSaleAction } from "@/lib/actions/admin/sales";
import { useFinanceOptions } from "@/components/admin/FinanceOptionsProvider";
import { buildChargeLink, openAmount } from "@/lib/finance/charge";
import { matchesText, matchesValue, parseListFilters } from "@/lib/utils/list-filters";
import { formatBRL } from "@/lib/utils/money";
import { formatShortDatePtBR } from "@/lib/utils/date-format";
import type { AppointmentWithRelations, Product, Sale, SaleDraft, SaleItemType, Service } from "@/types";

/** "product" = tela Vendas; "service" = tela Serviços (serviço, pacote e item avulso). */
export type SalesScope = SaleItemType;

interface SalesManagerProps {
  scope: SalesScope;
  sales: Sale[];
  products: Product[];
  services: Service[];
  defaults: { dateFrom: string; dateTo: string };
  /** Só na tela Serviços: concluídos sem venda de serviço (sessão de pacote, "Concluir sem venda"). */
  withoutSale?: AppointmentWithRelations[];
  /** Só na tela Vendas: comandas abertas (0037). */
  drafts?: SaleDraft[];
}

/**
 * A parte da venda que é desta tela. Venda com produto e serviço aparece nas duas, cada uma com
 * as suas linhas; desconto e recebido entram na proporção das linhas, para as somas não contarem duas vezes.
 */
function scopedSale(sale: Sale, scope: SalesScope) {
  const items = sale.items.filter((i) => i.type === scope);
  const gross = sale.items.reduce((sum, i) => sum + i.totalCents, 0);
  const part = items.reduce((sum, i) => sum + i.totalCents, 0);
  const share = (cents: number) => (gross > 0 && part !== gross ? Math.round((cents * part) / gross) : cents);
  return {
    sale,
    items,
    others: sale.items.filter((i) => i.type !== scope),
    totalCents: share(sale.totalCents),
    paidCents: Math.min(share(sale.paidCents), share(sale.totalCents)),
  };
}

export function filterSales(sales: Sale[], f: ReturnType<typeof parseListFilters>) {
  return sales.filter(
    (s) =>
      matchesText(f.customer, s.customer?.fullName, s.customer?.phone) &&
      (!f.productId || s.items.some((i) => i.type === "product" && i.refId === f.productId)) &&
      (!f.serviceId || s.items.some((i) => i.type === "service" && i.refId === f.serviceId)) &&
      (!f.status || s.status === f.status) &&
      matchesValue(s.totalCents, f)
  );
}

export function SalesManager({ scope, sales, products, services, defaults, withoutSale = [], drafts = [] }: SalesManagerProps) {
  const fin = useFinanceOptions();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [newSaleOpen, setNewSaleOpen] = useState(false);
  const [openDraft, setOpenDraft] = useState<SaleDraft | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiving, setReceiving] = useState<Sale | null>(null);
  const [cancelling, setCancelling] = useState<Sale | null>(null);
  const [correcting, setCorrecting] = useState<Sale | null>(null);

  const filters = useMemo(() => parseListFilters(searchParams, defaults), [searchParams, defaults]);
  const visible = useMemo(
    () =>
      filterSales(sales, { ...filters, minCents: null, maxCents: null })
        .filter((s) => s.items.some((i) => i.type === scope))
        .map((s) => scopedSale(s, scope))
        .filter((v) => matchesValue(v.totalCents, filters)),
    [sales, filters, scope]
  );
  const visibleWithoutSale = useMemo(
    () =>
      withoutSale.filter(
        (a) => matchesText(filters.customer, a.customer.fullName, a.customer.phone) && (!filters.serviceId || a.serviceId === filters.serviceId)
      ),
    [withoutSale, filters]
  );
  const list = useFilterTransition(visible, (v) => v.sale.id);
  const listWithoutSale = useFilterTransition(visibleWithoutSale, (a) => a.id);
  const active = visible.filter((v) => v.sale.status !== "cancelled");
  const total = active.reduce((s, x) => s + x.totalCents, 0);
  const received = active.reduce((s, x) => s + x.paidCents, 0);
  const isProducts = scope === "product";

  function refresh() {
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setNewSaleOpen(true)}>
          <Plus size={16} /> {isProducts ? "Nova venda" : "Lançar serviço"}
        </Button>
        {isProducts ? (
          <Button variant="secondary" onClick={() => setReceiptOpen(true)}>
            <ReceiptText size={16} /> Registrar pelo comprovante
          </Button>
        ) : null}
        <Button
          variant="secondary"
          onClick={() => window.dispatchEvent(new CustomEvent<PanelActionId>(OPEN_ACTION_EVENT, { detail: "quote" }))}
        >
          <FileText size={16} /> Montar orçamento
        </Button>
      </div>

      {drafts.length > 0 ? <OpenTabsList drafts={drafts} onOpen={setOpenDraft} /> : null}

      <FilterBar
        fields={["date", "customer", isProducts ? "product" : "service", "value", "status"]}
        defaults={defaults}
        products={products.map((p) => ({ value: p.id, label: p.name }))}
        services={services.map((s) => ({ value: s.id, label: s.name }))}
        statuses={[
          { value: "paid", label: "Pago" },
          { value: "open", label: "Em aberto" },
          { value: "cancelled", label: "Cancelada" },
        ]}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label={isProducts ? "Vendas" : "Serviços cobrados"}
          value={String(active.length)}
          hint={!isProducts && visibleWithoutSale.length > 0 ? `+ ${visibleWithoutSale.length} sem venda` : "no filtro atual"}
        />
        <StatTile label={isProducts ? "Total vendido" : "Total em serviços"} value={formatBRL(total)} />
        <StatTile label="Recebido" value={formatBRL(received)} tone="in" />
        <StatTile label="Falta receber" value={formatBRL(total - received)} tone={total - received > 0 ? "warn" : undefined} />
      </div>

      {list.entries.length === 0 ? (
        <div className="rounded-2xl border border-brand-beige bg-white">
          <EmptyState
            title={isProducts ? "Nenhuma venda de produto encontrada" : "Nenhum serviço cobrado encontrado"}
            hint={isProducts ? "Mude os filtros ou registre uma nova venda." : "Mude os filtros ou lance um serviço."}
          />
        </div>
      ) : (
        <ul data-cascata data-filtro={list.group} className="space-y-2">
          {list.entries.map(({ item: { sale, items, others, totalCents, paidCents }, key, state }) => (
            <li key={key} data-fkey={key} className={cn("rounded-2xl border border-brand-beige bg-white p-4 text-sm", filterItemClass(state))}>
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-brand-graphite">{sale.customer?.fullName ?? "Venda avulsa"}</p>
                    <SaleStatusBadge status={sale.status} partial={sale.paidCents > 0} />
                  </div>
                  <p className="mt-0.5 text-xs text-brand-graphite/70">
                    {formatShortDatePtBR(sale.saleDate)}
                    {sale.paymentMethod ? ` · ${fin.methodLabel(sale.paymentMethod)}` : ""}
                    {sale.creditCents > 0 ? ` · ${formatBRL(sale.creditCents)} pago com saldo` : ""}
                    {sale.appointmentId ? " · atendimento" : ""}
                  </p>
                  <p className="mt-1.5 text-brand-graphite/80">{describeItems(items)}</p>
                  {others.length > 0 ? (
                    <p className="mt-0.5 text-xs text-brand-graphite/70">
                      Na mesma venda: {describeItems(others)} (em {isProducts ? "Serviços" : "Vendas"})
                    </p>
                  ) : null}
                  {sale.notes ? <p className="mt-1 whitespace-pre-line text-xs text-brand-graphite/70">{sale.notes}</p> : null}
                </div>
                <div className="text-right">
                  <p className="text-base font-semibold tabular-nums text-brand-graphite">{formatBRL(totalCents)}</p>
                  {others.length > 0 ? (
                    <p className="text-xs text-brand-graphite/70">venda toda {formatBRL(sale.totalCents)}</p>
                  ) : null}
                  {sale.discountCents > 0 ? (
                    <p className="text-xs text-brand-graphite/70">desconto {formatBRL(sale.discountCents)}</p>
                  ) : null}
                  {sale.status === "open" ? (
                    <p className="text-xs font-medium text-amber-800">
                      falta {formatBRL(others.length > 0 ? totalCents - paidCents : openAmount(sale))}
                    </p>
                  ) : null}
                </div>
              </div>
              {sale.status !== "cancelled" ? (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-brand-beige/70 pt-3">
                  {sale.status === "open" ? (
                    <>
                      <Button className="!px-3 !py-1.5 text-xs" onClick={() => setReceiving(sale)}>
                        <HandCoins size={14} /> Receber
                      </Button>
                      {sale.customer ? (
                        <a
                          href={buildChargeLink(sale.customer.phone, sale.customer.fullName, [sale])}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-secondary !px-3 !py-1.5 text-xs"
                        >
                          <MessageCircle size={14} /> Cobrar no WhatsApp
                        </a>
                      ) : null}
                    </>
                  ) : null}
                  <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => setCorrecting(sale)}>
                    <PencilLine size={14} /> Corrigir venda
                  </Button>
                  <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => setCancelling(sale)}>
                    <Ban size={14} /> Cancelar venda
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {listWithoutSale.entries.length > 0 ? (
        <section className="space-y-2">
          <div>
            <h2 className="font-serif text-lg text-brand-forest">Feitos sem venda no período</h2>
            <p className="text-xs text-brand-graphite/70">
              Sessões de pacote (o valor entrou na venda do pacote) e atendimentos concluídos sem venda. Não somam no total acima.
            </p>
          </div>
          <ul data-cascata data-filtro={listWithoutSale.group} className="space-y-2">
            {listWithoutSale.entries.map(({ item: a, key, state }) => (
              <li
                key={key}
                data-fkey={key}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl border border-brand-beige bg-white p-4 text-sm",
                  filterItemClass(state)
                )}
              >
                <div className="min-w-0">
                  <p className="font-medium text-brand-graphite">{a.customer.fullName}</p>
                  <p className="mt-0.5 text-xs text-brand-graphite/70">
                    {formatShortDatePtBR(a.date)} · {a.startTime}
                  </p>
                  <p className="mt-1.5 text-brand-graphite/80">{a.service.name}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-cream px-2.5 py-0.5 text-xs font-medium text-brand-graphite/70">
                  {a.customerPackageId ? (
                    <>
                      <Layers size={12} aria-hidden="true" /> Sessão de pacote
                    </>
                  ) : (
                    "Sem venda"
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <SaleModal
        open={newSaleOpen}
        onClose={() => setNewSaleOpen(false)}
        onCompleted={() => {
          setNewSaleOpen(false);
          refresh();
        }}
      />
      <SaleModal
        open={!!openDraft}
        draft={openDraft}
        onClose={() => setOpenDraft(null)}
        onCompleted={() => {
          setOpenDraft(null);
          refresh();
        }}
      />
      <SaleModal
        open={!!correcting}
        correcting={correcting}
        onClose={() => setCorrecting(null)}
        onCompleted={() => {
          setCorrecting(null);
          refresh();
        }}
      />
      <ReceiptSaleModal
        open={receiptOpen}
        onClose={() => setReceiptOpen(false)}
        onCompleted={() => {
          setReceiptOpen(false);
          refresh();
        }}
      />
      <ReceivePaymentModal
        sale={receiving}
        onClose={() => setReceiving(null)}
        onCompleted={() => {
          setReceiving(null);
          refresh();
        }}
      />
      <CancelSaleModal
        sale={cancelling}
        onClose={() => setCancelling(null)}
        onCompleted={() => {
          setCancelling(null);
          refresh();
        }}
      />
    </div>
  );
}

function describeItems(items: Sale["items"]) {
  return items.map((i) => `${i.description}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ");
}

export function CancelSaleModal({ sale, onClose, onCompleted }: { sale: Sale | null; onClose: () => void; onCompleted: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleConfirm() {
    if (!sale) return;
    setBusy(true);
    try {
      setError(null);
      const result = await cancelSaleAction(sale.id, reason.trim() || undefined);
      if (!result.ok) return setError(result.error);
      setReason("");
      onCompleted();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!sale} onClose={onClose} title="Cancelar venda">
      {sale ? (
        <div className="space-y-4">
          <p className="text-sm text-brand-graphite/80">
            A venda inteira é cancelada ({describeItems(sale.items)}). Os produtos voltam para o estoque
            {sale.paidCents > 0 ? ` e o valor já recebido (${formatBRL(sale.paidCents)}) sai do saldo como estorno` : ""}. Não
            dá para desfazer.
          </p>
          <div>
            <FieldLabel htmlFor="cancel-reason">Motivo (opcional)</FieldLabel>
            <Textarea id="cancel-reason" rows={2} className="!min-h-0" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <div className="flex justify-end gap-3">
            <Button variant="ghost" onClick={onClose}>
              Voltar
            </Button>
            <Button onClick={handleConfirm} disabled={busy}>
              {busy ? "Cancelando..." : "Cancelar venda"}
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
