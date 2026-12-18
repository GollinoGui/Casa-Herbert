"use client";

import { SearchSelect } from "@/components/ui/SearchSelect";
import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, CalendarPlus, CheckCircle2, ChevronDown, History, Layers, Pencil, Plus } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { FieldLabel, Input, Select, Textarea } from "@/components/ui/Field";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { DiscountInput } from "@/components/ui/DiscountInput";
import { discountCentsOf, NO_DISCOUNT, type Discount } from "@/lib/utils/discount";
import { EmptyState } from "@/components/admin/EmptyState";
import { CustomerPicker } from "@/components/admin/CustomerPicker";
import { useFinanceOptions } from "@/components/admin/FinanceOptionsProvider";
import { CardFeeNotice, InstallmentsSelect } from "@/components/admin/CardFeeFields";
import {
  extendPackageValidityAction,
  consumePackageSessionAction,
  getCustomerPackageAction,
  listPackageSessionsAction,
  listServicePackagesAction,
  saveServicePackageAction,
  sellPackageAction,
} from "@/lib/actions/admin/packages";
import {
  PackageSessionsForm,
  PackageSessionsModal,
  PastPackageSessionModal,
  freeSessions,
} from "@/components/admin/PackageSessionsScheduler";
import { AppointmentDetailModal } from "@/components/admin/AppointmentDetailModal";
import { listCustomersAction } from "@/lib/actions/admin/customers";
import { formatBRL } from "@/lib/utils/money";
import { addDaysToDateStr, diffInCalendarDays, formatShortDatePtBR, formatWeekdayPtBR, todayDateStr } from "@/lib/utils/date-format";
import { cn } from "@/lib/utils/cn";
import { reportFailure } from "@/lib/panel/problems";
import type { Customer, CustomerPackage, CustomerPackageStatus, PackageSession, PaymentMethod, Service, ServicePackage } from "@/types";

const STATUS_LABEL: Record<CustomerPackageStatus, string> = {
  active: "Em andamento",
  finished: "Concluído",
  cancelled: "Cancelado",
};

export function PackagesManager({
  catalog,
  customerPackages,
  services,
}: {
  catalog: ServicePackage[];
  customerPackages: CustomerPackage[];
  services: Service[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"clientes" | "catalogo">("clientes");
  const [status, setStatus] = useState<CustomerPackageStatus>("active");
  const [editing, setEditing] = useState<ServicePackage | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [sellOpen, setSellOpen] = useState(false);
  const [scheduling, setScheduling] = useState<CustomerPackage | null>(null);
  const [extending, setExtending] = useState<CustomerPackage | null>(null);
  const [recordingPast, setRecordingPast] = useState<CustomerPackage | null>(null);

  const visible = customerPackages.filter((p) => p.status === status);
  const pendingValue = customerPackages
    .filter((p) => p.status === "active")
    // Vendido fiado ou pago em parte: o que entrou cobre primeiro as sessões já feitas.
    .reduce((sum, p) => sum + Math.max(0, p.receivedCents - p.sessionsUsed * p.sessionValueCents), 0);
  const pendingSessions = customerPackages
    .filter((p) => p.status === "active")
    .reduce((sum, p) => sum + p.sessionsTotal - p.sessionsUsed, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-brand-cream/70 p-1" role="tablist" aria-label="Pacotes">
          {(
            [
              ["clientes", "Pacotes das clientes"],
              ["catalogo", "Pacotes oferecidos"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={cn(
                "alvo-cheio rounded-lg px-3 py-2 text-sm font-medium transition",
                tab === value ? "bg-white text-brand-forest shadow-softer" : "text-brand-graphite/70 hover:text-brand-graphite"
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {tab === "catalogo" ? (
            <Button
              variant="secondary"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus size={16} /> Novo pacote
            </Button>
          ) : null}
          <Button onClick={() => setSellOpen(true)} disabled={!catalog.some((p) => p.isActive)}>
            <Layers size={16} /> Vender pacote
          </Button>
        </div>
      </div>

      {tab === "clientes" ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Card className="p-5">
              <p className="text-xs font-medium text-brand-graphite/70">Sessões a cumprir</p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-brand-forest">{pendingSessions}</p>
              <p className="text-xs text-brand-graphite/70">nos pacotes em andamento</p>
            </Card>
            <Card className="p-5">
              <p className="text-xs font-medium text-brand-graphite/70">Valor já recebido por sessões a fazer</p>
              <p className="valor-sensivel mt-2 text-2xl font-semibold tabular-nums text-brand-graphite">{formatBRL(pendingValue)}</p>
              <p className="text-xs text-brand-graphite/70">o que as clientes já pagaram, menos as sessões feitas</p>
            </Card>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(STATUS_LABEL) as CustomerPackageStatus[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                aria-pressed={status === s}
                className={cn(
                  "alvo-cheio rounded-full border px-3 py-1.5 text-xs font-medium transition",
                  status === s ? "border-brand-forest bg-brand-forest text-brand-ink" : "border-brand-beige text-brand-graphite/70 hover:border-brand-sage"
                )}
              >
                {STATUS_LABEL[s]} ({customerPackages.filter((p) => p.status === s).length})
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <Card className="p-6">
              <EmptyState
                compact
                title={status === "active" ? "Nenhum pacote em andamento" : "Nada por aqui"}
                hint={catalog.length ? "Venda um pacote pelo botão acima ou pela ficha da cliente." : "Cadastre antes um pacote em “Pacotes oferecidos”."}
              />
            </Card>
          ) : (
            <ul data-cascata className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {visible.map((p) => (
                <li key={p.id}>
                  <CustomerPackageCard
                    pkg={p}
                    onSchedule={() => setScheduling(p)}
                    onExtend={() => setExtending(p)}
                    onRecordPast={() => setRecordingPast(p)}
                    onChanged={() => router.refresh()}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <Card className="p-5">
          {catalog.length === 0 ? (
            <EmptyState compact title="Nenhum pacote cadastrado" hint="Ex.: 6 sessões de Terapia Capilar com preço fechado." />
          ) : (
            <ul className="divide-y divide-brand-beige">
              {catalog.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className={cn("font-medium text-brand-graphite", !p.isActive && "opacity-60")}>
                      {p.name} {!p.isActive ? <span className="text-xs font-normal">(desativado)</span> : null}
                    </p>
                    <p className="text-xs text-brand-graphite/70">
                      {p.serviceName} · {p.sessions} sessões · {formatBRL(p.priceCents)} ({formatBRL(Math.round(p.priceCents / p.sessions))} por sessão)
                      {p.validDays ? ` · vale ${p.validDays} dias` : ""}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    className="!px-3 !py-1.5 text-xs"
                    onClick={() => {
                      setEditing(p);
                      setFormOpen(true);
                    }}
                  >
                    <Pencil size={14} /> Editar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <PackageFormModal
        open={formOpen}
        pkg={editing}
        services={services}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false);
          router.refresh();
        }}
      />
      <PackageSessionsModal
        open={!!scheduling}
        pkg={scheduling}
        onClose={() => setScheduling(null)}
        onDone={() => {
          setScheduling(null);
          router.refresh();
        }}
      />
      <PastPackageSessionModal
        pkg={recordingPast}
        onClose={() => setRecordingPast(null)}
        onDone={() => {
          setRecordingPast(null);
          router.refresh();
        }}
      />
      <ExtendValidityModal
        pkg={extending}
        onClose={() => setExtending(null)}
        onDone={() => {
          setExtending(null);
          router.refresh();
        }}
      />
      <SellPackageModal
        open={sellOpen}
        onClose={() => setSellOpen(false)}
        onCompleted={() => {
          setSellOpen(false);
          setTab("clientes");
          setStatus("active");
          router.refresh();
        }}
      />
    </div>
  );
}

export function CustomerPackageCard({
  pkg,
  compact,
  onSchedule,
  onExtend,
  onRecordPast,
  onChanged,
}: {
  pkg: CustomerPackage;
  compact?: boolean;
  /** Algo mudou numa sessão aberta pela lista (atendida, remarcada, desmarcada). */
  onChanged?: () => void;
  /** Mostra "Agendar sessões" quando sobra sessão sem data. */
  onSchedule?: () => void;
  /** Mostra "Mudar validade" em pacote em andamento com prazo. */
  onExtend?: () => void;
  /** Mostra "Registrar sessão já feita" quando sobra sessão sem data. */
  onRecordPast?: () => void;
}) {
  const remaining = pkg.sessionsTotal - pkg.sessionsUsed;
  const free = freeSessions(pkg);
  const today = todayDateStr();
  const expired = pkg.status === "active" && pkg.expiresOn !== null && pkg.expiresOn < today;
  const daysLeft = pkg.status === "active" && pkg.expiresOn && !expired ? diffInCalendarDays(pkg.expiresOn, today) : null;
  const expiringSoon = daysLeft !== null && daysLeft <= 15 && free > 0;
  return (
    <div className={cn("rounded-2xl border border-brand-beige bg-white", compact ? "p-3" : "p-4 shadow-softer")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {!compact ? (
            <Link href={`/admin/clientes?cliente=${pkg.customerId}`} className="block truncate font-medium text-brand-graphite hover:underline">
              {pkg.customerName}
            </Link>
          ) : null}
          <p className={cn("truncate", compact ? "text-sm font-medium text-brand-graphite" : "text-xs text-brand-graphite/70")}>{pkg.name}</p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold",
            pkg.status === "active"
              ? expired || expiringSoon
                ? "bg-amber-100 text-amber-900"
                : "bg-brand-sage/20 text-brand-moss"
              : "bg-brand-cream text-brand-graphite/70"
          )}
        >
          {expired
            ? "Vencido"
            : expiringSoon
              ? daysLeft === 0
                ? "Vence hoje"
                : `Vence em ${daysLeft} dia${daysLeft === 1 ? "" : "s"}`
              : STATUS_LABEL[pkg.status]}
        </span>
      </div>
      <div className="mt-3 flex gap-1" aria-hidden="true">
        {Array.from({ length: pkg.sessionsTotal }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-2 flex-1 rounded-full",
              i < pkg.sessionsUsed ? "bg-brand-forest" : i < pkg.sessionsUsed + pkg.sessionsScheduled ? "bg-brand-sage" : "bg-brand-beige"
            )}
          />
        ))}
      </div>
      <p className="mt-2 text-xs text-brand-graphite/70">
        <strong className="text-brand-graphite">{pkg.sessionsUsed}</strong> de {pkg.sessionsTotal} feitas
        {pkg.status === "active" ? ` · faltam ${remaining}` : ""}
        {pkg.status === "active" && pkg.sessionsScheduled ? ` (${pkg.sessionsScheduled} agendada${pkg.sessionsScheduled > 1 ? "s" : ""})` : ""}
        {pkg.expiresOn ? ` · vale até ${formatShortDatePtBR(pkg.expiresOn)}` : ""}
      </p>
      {pkg.sessionsUsed + pkg.sessionsScheduled > 0 || pkg.status === "active" ? (
        <PackageSessionList pkg={pkg} free={pkg.status === "active" ? free : 0} onChanged={onChanged} />
      ) : null}
      {(onSchedule && pkg.status === "active" && free > 0 && !expired) ||
      (onRecordPast && pkg.status === "active" && free > 0) ||
      (onExtend && pkg.status === "active" && pkg.expiresOn) ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {onSchedule && pkg.status === "active" && free > 0 && !expired ? (
            <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={onSchedule}>
              <CalendarPlus size={14} /> Agendar {free === 1 ? "1 sessão" : `${free} sessões`}
            </Button>
          ) : null}
          {onRecordPast && pkg.status === "active" && free > 0 ? (
            <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={onRecordPast}>
              <History size={14} /> Registrar sessão já feita
            </Button>
          ) : null}
          {onExtend && pkg.status === "active" && pkg.expiresOn ? (
            <Button variant={expired ? "secondary" : "ghost"} className="!px-3 !py-1.5 text-xs" onClick={onExtend}>
              <CalendarClock size={14} /> {expired ? "Estender validade" : "Mudar validade"}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

type SessionTone = "done" | "today" | "late" | "planned" | "missed" | "returned";

function sessionState(session: PackageSession, today: string): { label: string; tone: SessionTone } {
  if (session.status === "COMPLETED") return { label: "Atendida", tone: "done" };
  if (session.status === "CANCELLED") {
    const what = session.noShow ? "Faltou" : "Desmarcou";
    return session.packageOutcome === "counted"
      ? { label: `${what} · contou`, tone: "missed" }
      : { label: `${what} · voltou ao pacote`, tone: "returned" };
  }
  if (session.date === today) return { label: "Hoje", tone: "today" };
  if (session.date < today) return { label: "Falta lançar", tone: "late" };
  return { label: session.status === "PENDING" ? "A confirmar" : "Marcada", tone: "planned" };
}

const TONE_CLASS: Record<SessionTone, string> = {
  done: "bg-brand-forest text-brand-ink",
  today: "bg-brand-gold/25 text-brand-graphite",
  late: "bg-amber-100 text-amber-900",
  planned: "bg-brand-sage/20 text-brand-moss",
  missed: "bg-brand-cream text-brand-graphite/70",
  returned: "bg-brand-cream text-brand-graphite/70",
};

/**
 * Sessões do pacote em ordem: tocar numa abre o atendimento (remarcar, desmarcar, faltou);
 * a do dia, ou a que passou sem lançar, já tem o "Atendida" ali mesmo.
 */
function PackageSessionList({ pkg, free, onChanged }: { pkg: CustomerPackage; free: number; onChanged?: () => void }) {
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<PackageSession[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const today = todayDateStr();

  // pkg muda de identidade a cada recarga da lista: atualiza as sessões junto.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listPackageSessionsAction(pkg.id).then((list) => {
      if (!cancelled) setSessions(list);
    });
    return () => {
      cancelled = true;
    };
  }, [open, pkg]);

  function reload() {
    listPackageSessionsAction(pkg.id).then(setSessions);
    onChanged?.();
  }

  function markAttended(appointmentId: string) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await consumePackageSessionAction(appointmentId, pkg.id);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        reload();
      } catch (err) {
        setError((await reportFailure(err, { shownByScreen: true })).title);
      }
    });
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="alvo-toque inline-flex items-center gap-1 text-xs font-medium text-brand-moss hover:underline"
      >
        <ChevronDown size={14} className={cn("transition-transform", open && "rotate-180")} aria-hidden="true" />
        {open ? "Esconder sessões" : "Ver sessões"}
      </button>
      {open ? (
        sessions === null ? (
          <p className="mt-2 text-xs text-brand-graphite/70">Carregando...</p>
        ) : (
          <ol className="mt-2 space-y-1">
            {sessions.map((session) => {
              const state = sessionState(session, today);
              const canAttend = session.status === "CONFIRMED" && session.date <= today;
              return (
                <li key={session.appointmentId} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelected(session.appointmentId)}
                    className={cn(
                      "flex min-w-0 flex-1 items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition hover:border-brand-sage",
                      state.tone === "today" || state.tone === "late" ? "border-brand-gold/60" : "border-brand-beige",
                      state.tone === "returned" && "opacity-70"
                    )}
                  >
                    <span className="w-8 shrink-0 text-center font-semibold tabular-nums text-brand-graphite">
                      {session.number ? `${session.number}/${session.total}` : "—"}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-brand-graphite/80">
                      <span className="capitalize">{formatWeekdayPtBR(session.date).slice(0, 3)}</span>,{" "}
                      {formatShortDatePtBR(session.date)} · {session.startTime}
                    </span>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", TONE_CLASS[state.tone])}>
                      {state.label}
                    </span>
                  </button>
                  {canAttend ? (
                    <Button
                      className="!px-2.5 !py-1.5 text-xs"
                      onClick={() => markAttended(session.appointmentId)}
                      disabled={isPending}
                      aria-label={`Marcar sessão ${session.number ?? ""} como atendida`}
                    >
                      <CheckCircle2 size={14} /> Atendida
                    </Button>
                  ) : null}
                </li>
              );
            })}
            {free > 0 ? (
              <li className="rounded-lg border border-dashed border-brand-beige px-2 py-1.5 text-xs text-brand-graphite/70">
                {free === 1 ? "1 sessão ainda sem data" : `${free} sessões ainda sem data`}
              </li>
            ) : null}
            {sessions.length === 0 && free === 0 ? (
              <li className="text-xs text-brand-graphite/70">Nenhuma sessão registrada.</li>
            ) : null}
          </ol>
        )
      ) : null}
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
      {open ? (
        <p className="mt-1.5 text-xs text-brand-graphite/70">Toque numa sessão para remarcar ou registrar que desmarcou/faltou.</p>
      ) : null}
      {open ? (
        <AppointmentDetailModal appointmentId={selected} open={!!selected} onClose={() => setSelected(null)} onMutated={reload} />
      ) : null}
    </div>
  );
}

function PackageFormModal({
  open,
  pkg,
  services,
  onClose,
  onSaved,
}: {
  open: boolean;
  pkg: ServicePackage | null;
  services: Service[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [sessions, setSessions] = useState("6");
  const [priceCents, setPriceCents] = useState<number | null>(null);
  const [validDays, setValidDays] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(pkg?.name ?? "");
    setServiceId(pkg?.serviceId ?? services[0]?.id ?? "");
    setSessions(String(pkg?.sessions ?? 6));
    setPriceCents(pkg?.priceCents ?? null);
    setValidDays(pkg?.validDays ? String(pkg.validDays) : "");
    setIsActive(pkg?.isActive ?? true);
    setError(null);
  }, [open, pkg, services]);

  const service = services.find((s) => s.id === serviceId);
  const sessionsN = Number(sessions);
  const fullPrice = service?.priceCents != null && sessionsN > 0 ? service.priceCents * sessionsN : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (priceCents == null) return setError("Informe o preço do pacote.");
    setSaving(true);
    try {
      setError(null);
      const result = await saveServicePackageAction(pkg?.id ?? null, {
        name,
        serviceId,
        sessions: sessionsN,
        priceCents,
        validDays: validDays ? Number(validDays) : null,
        isActive,
      });
      if (!result.ok) return setError(result.error);
      onSaved();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={pkg ? "Editar pacote" : "Novo pacote"}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <FieldLabel htmlFor="pk-name">Nome</FieldLabel>
          <Input id="pk-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Protocolo Terapia Capilar" required />
        </div>
        <div>
          <FieldLabel htmlFor="pk-service">Serviço</FieldLabel>
          <SearchSelect
            id="pk-service"
            value={serviceId}
            onChange={setServiceId}
            disabled={!!pkg}
            emptyText="Nenhum serviço encontrado."
            options={services.map((s) => ({ value: s.id, label: s.name }))}
          />
          {pkg ? <p className="mt-1 text-xs text-brand-graphite/70">O serviço não muda depois de criado: crie outro pacote.</p> : null}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <FieldLabel htmlFor="pk-sessions">Sessões</FieldLabel>
            <Input id="pk-sessions" type="number" min={2} max={100} value={sessions} onChange={(e) => setSessions(e.target.value)} required />
          </div>
          <div>
            <FieldLabel htmlFor="pk-price">Preço do pacote</FieldLabel>
            <MoneyInput id="pk-price" value={priceCents} allowEmpty onChange={setPriceCents} />
          </div>
        </div>
        {fullPrice != null && priceCents != null && priceCents < fullPrice ? (
          <p className="text-xs text-brand-moss">
            Avulso sairia {formatBRL(fullPrice)}: a cliente economiza {formatBRL(fullPrice - priceCents)}.
          </p>
        ) : null}
        <div>
          <FieldLabel htmlFor="pk-valid">Validade em dias (opcional)</FieldLabel>
          <Input id="pk-valid" type="number" min={1} max={1095} placeholder="Sem validade" value={validDays} onChange={(e) => setValidDays(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm text-brand-graphite">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="h-4 w-4 rounded border-brand-beige" />
          Disponível para vender
        </label>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

type PaymentMode = "full" | "partial" | "open";

export function SellPackageModal({
  open,
  onClose,
  onCompleted,
  customerId: fixedCustomerId,
}: {
  open: boolean;
  onClose: () => void;
  onCompleted: () => void;
  /** Vendendo pela ficha: a cliente já vem escolhida. */
  customerId?: string;
}) {
  const fin = useFinanceOptions();
  const [catalog, setCatalog] = useState<ServicePackage[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [packageId, setPackageId] = useState("");
  const [discount, setDiscount] = useState<Discount>(NO_DISCOUNT);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("full");
  const [method, setMethod] = useState<PaymentMethod>(() => fin.pickMethod());
  const [installments, setInstallments] = useState(1);
  const [partialCents, setPartialCents] = useState<number | null>(null);
  const [saleDate, setSaleDate] = useState(todayDateStr());
  const [dueDate, setDueDate] = useState(todayDateStr());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sold, setSold] = useState<CustomerPackage | null>(null);

  useEffect(() => {
    if (!open) return;
    setSold(null);
    setCustomerId(fixedCustomerId ?? "");
    setDiscount(NO_DISCOUNT);
    setPaymentMode("full");
    setMethod(fin.pickMethod());
    setInstallments(1);
    setPartialCents(null);
    setSaleDate(todayDateStr());
    setDueDate(todayDateStr());
    setNotes("");
    setError(null);
    listServicePackagesAction(true).then((list) => {
      setCatalog(list);
      setPackageId((current) => (list.some((p) => p.id === current) ? current : list[0]?.id ?? ""));
    });
    if (!fixedCustomerId) listCustomersAction().then(setCustomers);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pkg = catalog.find((p) => p.id === packageId);
  const discountCents = discountCentsOf(discount, pkg?.priceCents ?? 0);
  const total = Math.max(0, (pkg?.priceCents ?? 0) - discountCents);
  const paidNow = paymentMode === "full" ? total : paymentMode === "partial" ? partialCents ?? 0 : 0;
  const perSession = useMemo(() => (pkg ? Math.round(total / pkg.sessions) : 0), [pkg, total]);

  async function handleSubmit() {
    setError(null);
    if (!customerId) return setError("Escolha a cliente.");
    if (!pkg) return setError("Escolha o pacote.");
    if (!saleDate || saleDate > todayDateStr()) return setError("A data da venda não pode ser depois de hoje.");
    if (discountCents > pkg.priceCents) return setError("O desconto é maior que o preço do pacote.");
    if (paymentMode === "partial" && (!partialCents || partialCents >= total)) {
      return setError("No pagamento parcial, o valor recebido deve ser menor que o total.");
    }
    setSubmitting(true);
    let result: Awaited<ReturnType<typeof sellPackageAction>>;
    try {
      result = await sellPackageAction({
        packageId: pkg.id,
        customerId,
        saleDate,
        discountCents,
        dueDate: paymentMode === "full" ? undefined : dueDate,
        notes: notes || undefined,
        payment:
          paidNow > 0 ? { amountCents: paidNow, method, installments: method === "cartao_credito" ? installments : null } : undefined,
      });
    } catch (err) {
      setSubmitting(false);
      return setError(`${(await reportFailure(err, { shownByScreen: true })).title}. Confira em Pacotes se a venda entrou antes de tentar de novo.`);
    }
    if (!result.ok) {
      setSubmitting(false);
      return setError(result.error);
    }
    // A venda já entrou: se só a busca do pacote falhar, fecha e ele aparece na lista.
    const created = result.customerPackageId ? await getCustomerPackageAction(result.customerPackageId).catch(() => null) : null;
    setSubmitting(false);
    if (created) setSold(created);
    else onCompleted();
  }

  if (sold) {
    return (
      <Modal open={open} onClose={onCompleted} title="Agendar as sessões" widthClassName="max-w-lg">
        <p className="mb-4 rounded-xl bg-brand-sage/15 px-4 py-2.5 text-sm text-brand-graphite">Pacote vendido. Agora marque os dias das sessões.</p>
        <PackageSessionsForm pkg={sold} onDone={onCompleted} onSkip={onCompleted} skipLabel="Agendar depois" />
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} title="Vender pacote" widthClassName="max-w-lg">
      <div className="space-y-5">
        {!fixedCustomerId ? (
          <div>
            <FieldLabel>Cliente</FieldLabel>
            <CustomerPicker customers={customers} value={customerId} onChange={setCustomerId} emptyLabel="Escolha a cliente" />
          </div>
        ) : null}
        <div>
          <FieldLabel htmlFor="sp-package">Pacote</FieldLabel>
          {catalog.length === 0 ? (
            <p className="text-sm text-brand-graphite/70">
              Nenhum pacote disponível. Cadastre em <Link href="/admin/pacotes" className="font-medium text-brand-moss underline">Pacotes</Link>.
            </p>
          ) : (
            <SearchSelect
              id="sp-package"
              value={packageId}
              onChange={setPackageId}
              emptyText="Nenhum pacote encontrado."
              options={catalog.map((p) => ({
                value: p.id,
                label: p.name,
                hint: `${p.sessions} sessões · ${formatBRL(p.priceCents)}`,
              }))}
            />
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="sp-date">Data da venda</FieldLabel>
            <Input id="sp-date" type="date" max={todayDateStr()} value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
          </div>
          <div>
            <FieldLabel htmlFor="sp-discount">Desconto</FieldLabel>
            <DiscountInput id="sp-discount" value={discount} onChange={setDiscount} baseCents={pkg?.priceCents ?? 0} />
          </div>
          <div className="rounded-xl bg-brand-cream/60 px-4 py-2.5 text-sm sm:col-span-2">
            <p className="flex justify-between">
              <span>Total</span> <strong className="tabular-nums">{formatBRL(total)}</strong>
            </p>
            {pkg ? <p className="text-xs text-brand-graphite/70">{formatBRL(perSession)} por sessão</p> : null}
          </div>
        </div>

        <fieldset className="space-y-3">
          <legend className="mb-1.5 text-sm font-medium text-brand-graphite">Pagamento</legend>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-brand-cream/60 p-1">
            {(
              [
                ["full", "Pago agora"],
                ["partial", "Pago em parte"],
                ["open", "Fica em aberto"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setPaymentMode(value)}
                aria-pressed={paymentMode === value}
                className={cn(
                  "rounded-lg px-2 py-2 text-xs font-medium transition sm:text-sm",
                  paymentMode === value ? "bg-white text-brand-forest shadow-softer" : "text-brand-graphite/70"
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {paymentMode !== "open" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="sp-method">Forma de pagamento</FieldLabel>
                <Select id="sp-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                  {fin.methodChoices(method).map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </div>
              {paymentMode === "partial" ? (
                <div>
                  <FieldLabel htmlFor="sp-partial">Valor recebido</FieldLabel>
                  <MoneyInput id="sp-partial" value={partialCents} allowEmpty onChange={setPartialCents} />
                </div>
              ) : null}
              <InstallmentsSelect id="sp-installments" method={method} installments={installments} onChange={setInstallments} />
            </div>
          ) : null}
          {paymentMode !== "open" && paidNow > 0 ? (
            <CardFeeNotice method={method} installments={installments} amountCents={paidNow} />
          ) : null}
          {paymentMode !== "full" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="sp-due">Cobrar até</FieldLabel>
                <Input id="sp-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
              <p className="self-end pb-3 text-sm text-brand-graphite/70">
                Fica a receber: <strong className="tabular-nums">{formatBRL(Math.max(0, total - paidNow))}</strong>
              </p>
            </div>
          ) : null}
        </fieldset>

        <div>
          <FieldLabel htmlFor="sp-notes">Observações (opcional)</FieldLabel>
          <Textarea id="sp-notes" rows={2} className="!min-h-0" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <p className="text-xs text-brand-graphite/70">
          O dinheiro entra no caixa na data da venda (ou fica em Contas a receber). Em seguida você marca os dias das sessões; cada uma é
          descontada quando acontece, sem novo lançamento.
        </p>

        {error ? (
          <p role="alert" className="rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleSubmit} disabled={submitting || !pkg}>
            {submitting ? "Salvando..." : "Vender pacote"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ExtendValidityModal({ pkg, onClose, onDone }: { pkg: CustomerPackage | null; onClose: () => void; onDone: () => void }) {
  const today = todayDateStr();
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!pkg) return;
    const base = pkg.expiresOn && pkg.expiresOn > today ? pkg.expiresOn : today;
    setDate(addDaysToDateStr(base, 30));
    setError(null);
  }, [pkg, today]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!pkg) return;
    setSaving(true);
    try {
      setError(null);
      const result = await extendPackageValidityAction(pkg.id, date);
      if (!result.ok) return setError(result.error);
      onDone();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={!!pkg} onClose={onClose} title="Validade do pacote">
      {pkg ? (
        <form onSubmit={save} className="space-y-4">
          <p className="text-sm text-brand-graphite/80">
            <strong className="text-brand-graphite">{pkg.customerName}</strong> · {pkg.name}
            <br />
            {pkg.expiresOn
              ? `${pkg.expiresOn < today ? "Venceu em" : "Vale até"} ${formatShortDatePtBR(pkg.expiresOn)}.`
              : "Sem validade."}{" "}
            Faltam {pkg.sessionsTotal - pkg.sessionsUsed} de {pkg.sessionsTotal} sessões.
          </p>
          <div>
            <FieldLabel htmlFor="pkg-validade">Nova validade</FieldLabel>
            <Input id="pkg-validade" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} required />
            <div className="mt-2 flex flex-wrap gap-2">
              {[15, 30, 60].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setDate(addDaysToDateStr(pkg.expiresOn && pkg.expiresOn > today ? pkg.expiresOn : today, days))}
                  className="min-h-9 rounded-full border border-brand-beige px-3 text-xs font-medium text-brand-moss hover:bg-brand-sage/10"
                >
                  +{days} dias
                </button>
              ))}
            </div>
          </div>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving || !date}>
              Salvar validade
            </Button>
          </div>
        </form>
      ) : null}
    </Modal>
  );
}
