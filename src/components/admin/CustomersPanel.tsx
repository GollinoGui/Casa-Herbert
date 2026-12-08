"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, CalendarPlus, HandCoins, Layers, ListChecks, MessageCircle, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { CustomerRecordsCard } from "@/components/admin/CustomerRecordsCard";
import { CustomerCreditCard } from "@/components/admin/CustomerCreditCard";
import { CustomerTimeline } from "@/components/admin/CustomerTimeline";
import { CustomerPackageCard, SellPackageModal } from "@/components/admin/PackagesManager";
import { PackageSessionsModal, PastPackageSessionModal } from "@/components/admin/PackageSessionsScheduler";
import { WaitlistModal } from "@/components/admin/WaitlistManager";
import { listCustomerPackagesAction } from "@/lib/actions/admin/packages";
import { listCustomerRecordsAction } from "@/lib/actions/admin/customer-records";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { Input, Textarea, FieldLabel, Select, NameInput, PhoneInput, EmailInput } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/Badge";
import { NewAppointmentModal } from "@/components/admin/NewAppointmentModal";
import { SharedPhonePrompt } from "@/components/admin/SharedPhonePrompt";
import { useIsAdmin } from "@/components/admin/PanelUserProvider";
import { SaleModal } from "@/components/admin/SaleModal";
import { AppointmentDetailModal } from "@/components/admin/AppointmentDetailModal";
import { ReceivePaymentModal } from "@/components/admin/ReceivePaymentModal";
import { SaleStatusBadge } from "@/components/admin/FinanceBadges";
import { listSalesAction } from "@/lib/actions/admin/sales";
import { buildChargeLink, openAmount } from "@/lib/finance/charge";
import { formatBRL } from "@/lib/utils/money";
import { formatPhoneDisplay } from "@/lib/utils/phone";
import { formatShortDatePtBR, salonDateOf } from "@/lib/utils/date-format";
import { BIRTH_YEAR_UNKNOWN, MONTHS, formatBirthDate } from "@/lib/utils/birthday";
import {
  updateCustomerNotesAction,
  getCustomerAppointmentsAction,
  saveCustomerAction,
  getCustomerHistoryAction,
  setCustomerArchivedAction,
  deleteCustomerAction,
} from "@/lib/actions/admin/customers";
import type { CustomerHistoryCounts } from "@/lib/data/customers";
import { searchCustomers } from "@/lib/utils/customer-search";
import { cn } from "@/lib/utils/cn";
import type { Customer, AppointmentWithRelations, CustomerPackage, CustomerRecord, Sale } from "@/types";

interface CustomersPanelProps {
  customers: Customer[];
  initialCustomerId?: string;
}

export function CustomersPanel({ customers, initialCustomerId }: CustomersPanelProps) {
  const router = useRouter();
  // Secretária: dados, observações, agendamentos e lista de espera. Compras, pacotes e fotos ficam com o administrador.
  const isAdmin = useIsAdmin();
  const initial = customers.find((c) => c.id === initialCustomerId);
  const [showArchived, setShowArchived] = useState(!!initial?.archivedAt);
  const activeCustomers = useMemo(() => customers.filter((c) => !c.archivedAt), [customers]);
  const archivedCustomers = useMemo(() => customers.filter((c) => c.archivedAt), [customers]);
  const listed = showArchived ? archivedCustomers : activeCustomers;
  const [selectedId, setSelectedId] = useState<string | null>(initial?.id ?? activeCustomers[0]?.id ?? null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [history, setHistory] = useState<AppointmentWithRelations[]>([]);
  const [notesDraft, setNotesDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [customerSales, setCustomerSales] = useState<Sale[]>([]);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [receiving, setReceiving] = useState<Sale | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [packages, setPackages] = useState<CustomerPackage[]>([]);
  const [records, setRecords] = useState<CustomerRecord[]>([]);
  const [sellOpen, setSellOpen] = useState(false);
  const [scheduling, setScheduling] = useState<CustomerPackage | null>(null);
  const [recordingPast, setRecordingPast] = useState<CustomerPackage | null>(null);
  const [waitOpen, setWaitOpen] = useState(false);
  const detailRef = useRef<HTMLDivElement>(null);

  function loadSales(customerId: string) {
    if (isAdmin) listSalesAction({ customerId }).then(setCustomerSales);
  }

  function loadExtras(customerId: string) {
    if (!isAdmin) return;
    listCustomerPackagesAction({ customerId }).then(setPackages);
    listCustomerRecordsAction(customerId).then(setRecords);
  }

  const selected = customers.find((c) => c.id === selectedId) ?? null;
  const filtered = useMemo(() => searchCustomers(listed, query), [listed, query]);

  function switchList(archived: boolean) {
    if (archived === showArchived) return;
    setShowArchived(archived);
    setSelectedId((archived ? archivedCustomers : activeCustomers)[0]?.id ?? null);
  }

  function selectCustomer(customer: Customer) {
    setSelectedId(customer.id);
    // Abaixo de lg a lista fica em cima do detalhe; sem isso a troca acontece fora da tela.
    if (window.matchMedia("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }

  useEffect(() => {
    if (!selectedId) return;
    const customer = customers.find((c) => c.id === selectedId);
    setNotesDraft(customer?.notes ?? "");
    setDirty(false);
    getCustomerAppointmentsAction(selectedId).then(setHistory);
    loadSales(selectedId);
    setPackages([]);
    setRecords([]);
    loadExtras(selectedId);
    // Só ao trocar de cliente — um refresh da lista não pode apagar observações em edição.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  async function handleSaveNotes() {
    if (!selected) return;
    setSaving(true);
    await updateCustomerNotesAction(selected.id, notesDraft);
    setSaving(false);
    setDirty(false);
    router.refresh();
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[300px_1fr]">
      <Card className="flex max-h-96 flex-col p-3 lg:max-h-[75vh]">
        <div className="mb-2 flex gap-2">
          <div className="relative flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-graphite/70" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nome ou telefone"
              aria-label="Buscar cliente"
              className="!py-2 pl-9"
            />
          </div>
          <Button
            className="!px-3 !py-2"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            title="Cadastrar um cliente novo"
            data-guia="novo-cliente"
          >
            <Plus size={16} />
            Novo
          </Button>
        </div>
        {archivedCustomers.length > 0 || showArchived ? (
          <div role="tablist" aria-label="Quais clientes mostrar" className="mb-2 grid grid-cols-2 gap-1 rounded-full bg-brand-cream p-1 text-xs">
            {[
              { archived: false, label: `Ativos (${activeCustomers.length})` },
              { archived: true, label: `Arquivados (${archivedCustomers.length})` },
            ].map((tab) => (
              <button
                key={tab.label}
                role="tab"
                aria-selected={showArchived === tab.archived}
                onClick={() => switchList(tab.archived)}
                className={cn(
                  "alvo-cheio rounded-full px-3 py-1.5 font-medium transition",
                  showArchived === tab.archived ? "bg-brand-forest text-brand-ink" : "text-brand-graphite/70 hover:text-brand-graphite"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {filtered.length === 0 ? (
            <p className="p-3 text-sm text-brand-graphite/70">
              {listed.length === 0
                ? showArchived
                  ? "Nenhum cliente arquivado."
                  : "Nenhum cliente cadastrado."
                : "Nenhum cliente encontrado."}
              {query.trim() && !showArchived ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(true);
                  }}
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-brand-forest px-3 py-2 text-sm font-medium text-brand-ink"
                >
                  <Plus size={15} />
                  Cadastrar “{query.trim()}”
                </button>
              ) : null}
            </p>
          ) : (
            <ul className="space-y-1">
              {filtered.map((c) => (
                <li key={c.id}>
                  <button
                    onClick={() => selectCustomer(c)}
                    className={cn(
                      "w-full rounded-xl px-3 py-2.5 text-left text-sm transition",
                      selectedId === c.id ? "bg-brand-forest text-brand-ink" : "text-brand-graphite hover:bg-brand-cream"
                    )}
                  >
                    <p className="font-medium">{c.fullName}</p>
                    <p className={cn("text-xs", selectedId === c.id ? "text-brand-ink/80" : "text-brand-graphite/70")}>
                      {formatPhoneDisplay(c.phone)}
                      {c.phoneOwnerId ? ` · celular de ${customerName(customers, c.phoneOwnerId)}` : ""}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      {selected ? (
        <div ref={detailRef} className="scroll-mt-20 space-y-6">
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="break-words font-serif text-xl text-brand-forest">{selected.fullName}</h2>
                <p className="mt-1 text-sm text-brand-graphite/70">{formatPhoneDisplay(selected.phone)}</p>
                {selected.email ? <p className="break-all text-sm text-brand-graphite/70">{selected.email}</p> : null}
                {selected.birthDate ? (
                  <p className="text-sm text-brand-graphite/70">Aniversário: {formatBirthDate(selected.birthDate)}</p>
                ) : null}
                {selected.archivedAt ? (
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-brand-cream px-3 py-1 text-xs font-medium text-brand-graphite/80">
                    <Archive size={13} aria-hidden="true" /> Arquivado em {formatShortDatePtBR(salonDateOf(selected.archivedAt))}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  className="!px-3 !py-1.5 text-xs"
                  onClick={() => {
                    setEditing(selected);
                    setFormOpen(true);
                  }}
                >
                  <Pencil size={14} /> Editar
                </Button>
                {selected.archivedAt ? (
                  <>
                    {isAdmin ? (
                      <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => setRemoveOpen(true)}>
                        <Trash2 size={14} /> Excluir
                      </Button>
                    ) : null}
                    <Button
                      className="!px-3 !py-1.5 text-xs"
                      onClick={async () => {
                        await setCustomerArchivedAction(selected.id, false);
                        setShowArchived(false);
                        router.refresh();
                      }}
                    >
                      <ArchiveRestore size={14} /> Reativar
                    </Button>
                  </>
                ) : (
                  <>
                    <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => setRemoveOpen(true)}>
                      <Trash2 size={14} /> Remover
                    </Button>
                    <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => setWaitOpen(true)}>
                      <ListChecks size={14} /> Lista de espera
                    </Button>
                    <Button className="!px-3 !py-1.5 text-xs" onClick={() => setBookingOpen(true)}>
                      <CalendarPlus size={14} /> Agendar
                    </Button>
                  </>
                )}
              </div>
            </div>

            <div className="mt-5">
              <FieldLabel htmlFor="customer-notes">Observações internas</FieldLabel>
              <p className="mb-2 text-xs text-brand-graphite/70">
                Uso interno da equipe (ex.: preferências de horário). Nunca registre dados de saúde aqui.
              </p>
              <Textarea
                id="customer-notes"
                rows={3}
                value={notesDraft}
                onChange={(e) => {
                  setNotesDraft(e.target.value);
                  setDirty(true);
                }}
              />
              <div className="mt-2 flex items-center gap-3">
                <Button variant="secondary" onClick={handleSaveNotes} disabled={saving || !dirty}>
                  {saving ? "Salvando..." : "Salvar observações"}
                </Button>
              </div>
            </div>
          </Card>

          {isAdmin ? (
            <>
              <Card className="p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-serif text-lg text-brand-forest">Pendências e compras</h3>
                  <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => setPendingOpen(true)}>
                    <Plus size={14} /> Lançar pendência
                  </Button>
                </div>
                {(() => {
                  const open = customerSales.filter((s) => s.status === "open");
                  const totalOpen = open.reduce((sum, s) => sum + openAmount(s), 0);
                  return totalOpen > 0 ? (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      <p>
                        Em aberto: <strong className="tabular-nums">{formatBRL(totalOpen)}</strong>
                      </p>
                      <a
                        href={buildChargeLink(selected.phone, selected.fullName, open)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-brand-graphite"
                      >
                        <MessageCircle size={14} /> Cobrar no WhatsApp
                      </a>
                    </div>
                  ) : null;
                })()}
                {customerSales.length === 0 ? (
                  <p className="text-sm text-brand-graphite/70">Nenhuma compra registrada.</p>
                ) : (
                  <ul className="space-y-2">
                    {customerSales.slice(0, 15).map((sale) => (
                      <li key={sale.id} className="rounded-xl border border-brand-beige px-4 py-3 text-sm">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-brand-graphite">{sale.items.map((i) => `${i.description}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ")}</p>
                            <p className="text-xs text-brand-graphite/70">{formatShortDatePtBR(sale.saleDate)}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <SaleStatusBadge status={sale.status} partial={sale.paidCents > 0} />
                            <span className="font-medium tabular-nums">{formatBRL(sale.totalCents)}</span>
                          </div>
                        </div>
                        {sale.status === "open" ? (
                          <Button className="mt-2 !px-3 !py-1.5 text-xs" onClick={() => setReceiving(sale)}>
                            <HandCoins size={14} /> Receber {formatBRL(openAmount(sale))}
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <CustomerCreditCard customerId={selected.id} refreshKey={customerSales} />

              <Card className="p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h3 className="flex items-center gap-2 font-serif text-lg text-brand-forest">
                    <Layers size={18} strokeWidth={1.75} className="text-brand-moss" aria-hidden="true" /> Pacotes
                  </h3>
                  <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => setSellOpen(true)}>
                    <Plus size={14} /> Vender pacote
                  </Button>
                </div>
                {packages.length === 0 ? (
                  <p className="text-sm text-brand-graphite/70">Nenhum pacote vendido para esta cliente.</p>
                ) : (
                  <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {packages.map((p) => (
                      <li key={p.id}>
                        <CustomerPackageCard
                          pkg={p}
                          compact
                          onSchedule={() => setScheduling(p)}
                          onRecordPast={() => setRecordingPast(p)}
                          onChanged={() => {
                            loadExtras(selected.id);
                            router.refresh();
                          }}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <CustomerRecordsCard
                customer={selected}
                records={records}
                onChanged={() => {
                  loadExtras(selected.id);
                  router.refresh();
                }}
              />
            </>
          ) : null}

          <CustomerTimeline appointments={history} sales={customerSales} records={records} onOpenAppointment={setDetailId} />
        </div>
      ) : null}

      {isAdmin ? (
        <>
          <SellPackageModal
            open={sellOpen}
            customerId={selected?.id}
            onClose={() => setSellOpen(false)}
            onCompleted={() => {
              setSellOpen(false);
              if (selectedId) {
                loadExtras(selectedId);
                loadSales(selectedId);
                getCustomerAppointmentsAction(selectedId).then(setHistory);
              }
            }}
          />
          <PackageSessionsModal
            open={!!scheduling}
            pkg={scheduling}
            onClose={() => setScheduling(null)}
            onDone={() => {
              setScheduling(null);
              if (selectedId) {
                loadExtras(selectedId);
                getCustomerAppointmentsAction(selectedId).then(setHistory);
              }
            }}
          />
          <PastPackageSessionModal
            pkg={recordingPast}
            onClose={() => setRecordingPast(null)}
            onDone={() => {
              setRecordingPast(null);
              if (selectedId) {
                loadExtras(selectedId);
                getCustomerAppointmentsAction(selectedId).then(setHistory);
              }
            }}
          />
        </>
      ) : null}
      <WaitlistModal open={waitOpen} customerId={selected?.id} onClose={() => setWaitOpen(false)} onSaved={() => setWaitOpen(false)} />

      <RemoveCustomerModal
        customer={removeOpen ? selected : null}
        onClose={() => setRemoveOpen(false)}
        onDone={(removedId) => {
          setRemoveOpen(false);
          setSelectedId(listed.find((c) => c.id !== removedId)?.id ?? null);
          router.refresh();
        }}
      />

      <CustomerFormModal
        open={formOpen}
        customer={editing}
        customers={customers}
        prefill={query}
        onClose={() => setFormOpen(false)}
        onSaved={(customer) => {
          setFormOpen(false);
          setSelectedId(customer.id);
          router.refresh();
        }}
      />

      {isAdmin ? (
        <SaleModal
          open={pendingOpen}
          mode="pending"
          prefill={selected ? { customerId: selected.id } : null}
          onClose={() => setPendingOpen(false)}
          onCompleted={() => {
            setPendingOpen(false);
            if (selectedId) loadSales(selectedId);
          }}
        />
      ) : null}
      <AppointmentDetailModal
        appointmentId={detailId}
        open={!!detailId}
        onClose={() => setDetailId(null)}
        onMutated={() => {
          if (!selectedId) return;
          getCustomerAppointmentsAction(selectedId).then(setHistory);
          loadSales(selectedId);
          loadExtras(selectedId);
        }}
      />
      {isAdmin ? (
        <ReceivePaymentModal
          sale={receiving}
          onClose={() => setReceiving(null)}
          onCompleted={() => {
            setReceiving(null);
            if (selectedId) loadSales(selectedId);
          }}
        />
      ) : null}

      <NewAppointmentModal
        open={bookingOpen}
        onClose={() => setBookingOpen(false)}
        initialCustomerId={selected?.id}
        onCreated={() => {
          setBookingOpen(false);
          if (selectedId) getCustomerAppointmentsAction(selectedId).then(setHistory);
        }}
      />
    </div>
  );
}

function historySummary(h: CustomerHistoryCounts): string {
  const parts: string[] = [];
  const add = (n: number, one: string, many: string) => {
    if (n > 0) parts.push(`${n} ${n === 1 ? one : many}`);
  };
  add(h.appointments, "agendamento", "agendamentos");
  add(h.sales, "compra", "compras");
  add(h.packages, "pacote", "pacotes");
  add(h.records, "registro de acompanhamento", "registros de acompanhamento");
  // Lançamento de caixa sem venda ligada (raro): só conta se nada acima explicar o histórico.
  if (!parts.length) add(h.cashEntries, "lançamento no caixa", "lançamentos no caixa");
  return parts.join(", ");
}

/**
 * O aviso antes de tirar a ficha da lista. Arquivar é o caminho normal (reversível);
 * excluir de vez só aparece liberado para o administrador e para ficha sem histórico.
 */
function RemoveCustomerModal({
  customer,
  onClose,
  onDone,
}: {
  customer: Customer | null;
  onClose: () => void;
  onDone: (removedId: string) => void;
}) {
  const isAdmin = useIsAdmin();
  const [history, setHistory] = useState<CustomerHistoryCounts | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!customer) return;
    setHistory(null);
    setConfirmDelete(false);
    setError(null);
    getCustomerHistoryAction(customer.id).then(setHistory);
  }, [customer]);

  if (!customer) return <Modal open={false} onClose={onClose} title="Remover cliente">{null}</Modal>;

  const summary = history ? historySummary(history) : "";
  const canDelete = isAdmin && history !== null && summary === "";

  async function archive() {
    if (!customer) return;
    setBusy(true);
    await setCustomerArchivedAction(customer.id, true);
    setBusy(false);
    onDone(customer.id);
  }

  async function remove() {
    if (!customer) return;
    setBusy(true);
    setError(null);
    const result = await deleteCustomerAction(customer.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onDone(customer.id);
  }

  return (
    <Modal open onClose={onClose} title={customer.archivedAt ? "Excluir cliente" : "Remover cliente"}>
      <div className="space-y-4 text-sm text-brand-graphite">
        <p>
          O que fazer com a ficha de <strong>{customer.fullName}</strong>?
        </p>

        {history === null ? (
          <p className="text-brand-graphite/70">Conferindo o histórico...</p>
        ) : (
          <>
            {history.upcoming > 0 && !customer.archivedAt ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                Tem {history.upcoming} {history.upcoming === 1 ? "agendamento marcado" : "agendamentos marcados"}. Arquivar não
                desmarca: se a cliente não vem mais, cancele na agenda.
              </div>
            ) : null}

            {!customer.archivedAt ? (
              <div className="rounded-xl border border-brand-beige p-4">
                <p className="font-medium">Arquivar</p>
                <p className="mt-1 text-brand-graphite/70">
                  Some da lista, da busca e dos avisos do Início. O histórico continua nos relatórios e dá para reativar quando
                  quiser, em Arquivados.
                </p>
                <Button className="mt-3 !px-4 !py-2 text-xs" onClick={archive} disabled={busy}>
                  <Archive size={14} /> Arquivar
                </Button>
              </div>
            ) : null}

            {isAdmin ? (
              <div className="rounded-xl border border-red-200 p-4">
                <p className="font-medium text-red-700">Excluir para sempre</p>
                {summary ? (
                  <p className="mt-1 text-brand-graphite/70">
                    Não dá para excluir: a ficha tem {summary}, que fazem parte do caixa e dos relatórios.
                    {customer.archivedAt ? " Ela já está arquivada." : " Arquive em vez disso."}
                  </p>
                ) : confirmDelete ? (
                  <>
                    <p className="mt-1 text-red-700">
                      Tem certeza? A ficha, as observações e a lista de espera dela serão apagadas. <strong>Não dá para desfazer.</strong>
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button variant="ghost" className="!px-4 !py-2 text-xs" onClick={() => setConfirmDelete(false)} disabled={busy}>
                        Voltar
                      </Button>
                      <button
                        type="button"
                        onClick={remove}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-4 py-2 text-xs font-medium text-snow transition hover:bg-red-700 disabled:opacity-50"
                      >
                        <Trash2 size={14} /> {busy ? "Excluindo..." : "Sim, excluir para sempre"}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="mt-1 text-brand-graphite/70">
                      Sem agendamentos, compras ou pacotes: serve para cadastro feito por engano ou duplicado. Apaga a ficha de vez.
                    </p>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      disabled={!canDelete || busy}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-red-300 px-4 py-2 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 size={14} /> Excluir...
                    </button>
                  </>
                )}
              </div>
            ) : customer.archivedAt ? (
              <p className="text-brand-graphite/70">Só o administrador pode excluir uma ficha de vez.</p>
            ) : null}
          </>
        )}

        {error ? <p className="text-red-600">{error}</p> : null}
        <div className="flex justify-end pt-1">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function customerName(customers: Customer[], id: string) {
  return customers.find((c) => c.id === id)?.fullName ?? "outra cliente";
}

function CustomerFormModal({
  open,
  customer,
  customers,
  prefill = "",
  onClose,
  onSaved,
}: {
  open: boolean;
  customer: Customer | null;
  customers: Customer[];
  /** Cadastro novo: o que estava na busca vira o nome ou o telefone. */
  prefill?: string;
  onClose: () => void;
  onSaved: (customer: Customer) => void;
}) {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [birth, setBirth] = useState({ day: "", month: "", year: "" });
  const [error, setError] = useState<string | null>(null);
  /** Celular de outra ficha: aguardando a pessoa dizer se é parente. */
  const [phoneOwner, setPhoneOwner] = useState<{ fullName: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPhoneOwner(null);
    const typedPhone = !customer && /\d/.test(prefill) && !/[a-z]/i.test(prefill);
    setFullName(customer?.fullName ?? (typedPhone ? "" : prefill.trim()));
    setPhone(customer ? formatPhoneDisplay(customer.phone) : typedPhone ? prefill.trim() : "");
    setEmail(customer?.email ?? "");
    const [y, m, d] = customer?.birthDate?.split("-") ?? [];
    setBirth({ day: d ? String(Number(d)) : "", month: m ? String(Number(m)) : "", year: y && y !== BIRTH_YEAR_UNKNOWN ? y : "" });
    setError(null);
    // prefill só vale na abertura: digitar na busca com o modal aberto não reescreve o formulário.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, customer]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    save(false);
  }

  async function save(sharePhone: boolean) {
    if (Boolean(birth.day) !== Boolean(birth.month)) {
      setError("Para o aniversário, escolha o dia e o mês (o ano é opcional).");
      return;
    }
    if (birth.year && !/^\d{4}$/.test(birth.year)) {
      setError("Ano de nascimento com 4 números, ou deixe em branco.");
      return;
    }
    const birthDate =
      birth.day && birth.month
        ? `${birth.year || BIRTH_YEAR_UNKNOWN}-${birth.month.padStart(2, "0")}-${birth.day.padStart(2, "0")}`
        : "";
    setSaving(true);
    setError(null);
    const result = await saveCustomerAction(customer?.id ?? null, { fullName, phone, email, birthDate, sharePhone });
    setSaving(false);
    if (!result.ok) {
      if (result.phoneOwner) setPhoneOwner(result.phoneOwner);
      else setError(result.error);
      return;
    }
    setPhoneOwner(null);
    onSaved(result.customer);
  }

  return (
    <Modal open={open} onClose={onClose} title={customer ? "Editar cliente" : "Novo cliente"}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <FieldLabel htmlFor="c-name">Nome completo</FieldLabel>
          <NameInput id="c-name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
        </div>
        <div>
          <FieldLabel htmlFor="c-phone">WhatsApp com DDD</FieldLabel>
          <PhoneInput
            id="c-phone"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setPhoneOwner(null);
            }}
            required
          />
          {phoneOwner ? (
            <div className="mt-2">
              <SharedPhonePrompt
                ownerName={phoneOwner.fullName}
                saving={saving}
                onConfirm={() => save(true)}
                onCancel={() => {
                  setPhoneOwner(null);
                  document.getElementById("c-phone")?.focus();
                }}
              />
            </div>
          ) : customer?.phoneOwnerId ? (
            <p className="mt-1.5 text-xs text-brand-graphite/70">
              Usa o celular de {customerName(customers, customer.phoneOwnerId)} (parente). Se trocar de celular, os pedidos
              do site com o número novo passam a vir para esta ficha.
            </p>
          ) : (
            <p className="mt-1.5 text-xs text-brand-graphite/70">
              É pelo telefone que os pedidos de agendamento do site são ligados a esta ficha.
            </p>
          )}
        </div>
        <div>
          <FieldLabel htmlFor="c-email">E-mail (opcional)</FieldLabel>
          <EmailInput id="c-email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-brand-graphite">Aniversário (opcional)</legend>
          <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
            <Select aria-label="Dia" value={birth.day} onChange={(e) => setBirth((b) => ({ ...b, day: e.target.value }))}>
              <option value="">Dia</option>
              {Array.from({ length: 31 }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </Select>
            <Select aria-label="Mês" value={birth.month} onChange={(e) => setBirth((b) => ({ ...b, month: e.target.value }))}>
              <option value="">Mês</option>
              {MONTHS.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name}
                </option>
              ))}
            </Select>
            <Input
              aria-label="Ano (opcional)"
              inputMode="numeric"
              maxLength={4}
              placeholder="Ano"
              value={birth.year}
              onChange={(e) => setBirth((b) => ({ ...b, year: e.target.value.replace(/\D/g, "") }))}
            />
          </div>
          <p className="mt-1.5 text-xs text-brand-graphite/70">Aparece no Início na semana do aniversário. Só peça se a cliente quiser contar.</p>
        </fieldset>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving || !!phoneOwner}>
            {saving ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
