"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CalendarDays, Check, HandCoins, Layers, MessageCircle, NotebookPen, Plus, ReceiptText, ShoppingBag, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/Badge";
import { SaleStatusBadge, StatTile } from "@/components/admin/FinanceBadges";
import { useFinanceOptions } from "@/components/admin/FinanceOptionsProvider";
import { ReceivePaymentModal } from "@/components/admin/ReceivePaymentModal";
import { getCustomerAppointmentsAction } from "@/lib/actions/admin/customers";
import { getCustomerTabAction } from "@/lib/actions/admin/sales";
import { buildChargeLink, openAmount } from "@/lib/finance/charge";
import { formatBRL } from "@/lib/utils/money";
import { formatShortDatePtBR } from "@/lib/utils/date-format";
import { cn } from "@/lib/utils/cn";
import type { AppointmentWithRelations, CustomerRecord, Sale, SaleItem, SalePayment } from "@/types";

type Kind = "appointment" | "sale" | "record";
type Filter = Kind | "all" | "open";

interface Entry {
  key: string;
  kind: Kind;
  /** "YYYY-MM-DD HH:mm" para ordenar. */
  sort: string;
  date: string;
  title: string;
  detail: string;
  badge?: React.ReactNode;
  isPackageSession?: boolean;
  onClick?: () => void;
  /** Contas desta visita (ou a própria compra avulsa). */
  sales: Sale[];
  /** Aviso no lugar da conta: sessão de pacote, atendimento sem venda. */
  billNote?: string;
  /** Venda de um atendimento que já está na lista: só aparece à parte no filtro "Compras". */
  merged?: boolean;
}

const ICON: Record<Kind, LucideIcon> = { appointment: CalendarDays, sale: ShoppingBag, record: NotebookPen };
const PAGE = 20;

const MONTH = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (date: string) => {
  const label = MONTH.format(new Date(`${date.slice(0, 7)}-15T12:00:00Z`));
  return label.charAt(0).toUpperCase() + label.slice(1);
};

const itemLabel = (i: SaleItem) => `${i.description}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`;
const saleTitle = (s: Sale) => s.items.map(itemLabel).join(", ") || "Venda";

/** A conta de uma visita: o que foi cobrado, cada pagamento e o que falta. */
function SaleBill({ sale, payments, onReceive }: { sale: Sale; payments: SalePayment[]; onReceive?: (sale: Sale) => void }) {
  const fin = useFinanceOptions();
  // Pago que não está no caixa (venda antiga importada): mostra só o valor e a forma.
  const unlisted = sale.paidCents - sale.creditCents - payments.reduce((sum, p) => sum + p.amountCents, 0);
  const paidLines = [
    ...payments.map((p) => ({
      key: p.id,
      label: `${p.method ? fin.methodLabel(p.method) : "Pago"}${p.installments && p.installments > 1 ? ` em ${p.installments}x` : ""} · ${formatShortDatePtBR(p.date)}`,
      cents: p.amountCents,
    })),
    ...(sale.creditCents > 0 ? [{ key: "credit", label: "Saldo do cliente", cents: sale.creditCents }] : []),
    ...(unlisted > 0 ? [{ key: "unlisted", label: sale.paymentMethod ? fin.methodLabel(sale.paymentMethod) : "Pago", cents: unlisted }] : []),
  ];

  return (
    <div className="mt-3 border-t border-dashed border-brand-beige pt-3 text-sm">
      <ul className="space-y-1">
        {sale.items.map((i, index) => (
          <li key={index} className="flex justify-between gap-3 text-brand-graphite/80">
            <span className="min-w-0 break-words">{itemLabel(i)}</span>
            <span className="valor-sensivel shrink-0 tabular-nums">{formatBRL(i.totalCents)}</span>
          </li>
        ))}
        {sale.discountCents > 0 ? (
          <li className="flex justify-between gap-3 text-brand-graphite/80">
            <span>Desconto</span>
            <span className="valor-sensivel shrink-0 tabular-nums">-{formatBRL(sale.discountCents)}</span>
          </li>
        ) : null}
        <li className="flex items-center justify-between gap-3 font-medium text-brand-graphite">
          <span className="flex items-center gap-2">
            Total <SaleStatusBadge status={sale.status} partial={sale.paidCents > 0} />
          </span>
          <span className="valor-sensivel shrink-0 tabular-nums">{formatBRL(sale.totalCents)}</span>
        </li>
        {sale.status !== "cancelled"
          ? paidLines.map((p) => (
              <li key={p.key} className="flex justify-between gap-3 text-brand-graphite/80">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Check size={14} className="shrink-0 text-brand-moss" aria-hidden="true" />
                  Pagou: {p.label}
                </span>
                <span className="valor-sensivel shrink-0 tabular-nums">{formatBRL(p.cents)}</span>
              </li>
            ))
          : null}
      </ul>
      {sale.status === "open" ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
          <span>
            Falta pagar <strong className="valor-sensivel tabular-nums">{formatBRL(openAmount(sale))}</strong>
          </span>
          {onReceive ? (
            <Button className="!px-3 !py-1.5 text-xs" onClick={() => onReceive(sale)}>
              <HandCoins size={14} /> Receber
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

interface CustomerTabProps {
  customer: { fullName: string; phone: string };
  appointments: AppointmentWithRelations[];
  /** null = não carregou ainda, ou a pessoa não pode ver dinheiro (secretária). */
  sales: Sale[] | null;
  payments: SalePayment[];
  records?: CustomerRecord[];
  onOpenAppointment?: (id: string) => void;
  onReceive?: (sale: Sale) => void;
  onAddPending?: () => void;
}

/** A comanda da cliente: cada visita e compra, quando foi e o pagamento junto. */
export function CustomerTab({ customer, appointments, sales, payments, records = [], onOpenAppointment, onReceive, onAddPending }: CustomerTabProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(PAGE);
  const money = sales !== null;

  const paymentsBySale = useMemo(() => {
    const map = new Map<string, SalePayment[]>();
    for (const p of payments) map.set(p.saleId, [...(map.get(p.saleId) ?? []), p]);
    return map;
  }, [payments]);

  const entries = useMemo<Entry[]>(() => {
    const appointmentIds = new Set(appointments.map((a) => a.id));
    const isMerged = (s: Sale) => !!s.appointmentId && appointmentIds.has(s.appointmentId) && s.status !== "cancelled";
    const list: Entry[] = [
      ...appointments.map((a): Entry => {
        const bills = (sales ?? []).filter((s) => s.appointmentId === a.id && s.status !== "cancelled");
        return {
          key: `a-${a.id}`,
          kind: "appointment",
          sort: `${a.date} ${a.startTime}`,
          date: a.date,
          title: a.service.name,
          detail: `${formatShortDatePtBR(a.date)} · ${a.startTime}`,
          badge: <StatusBadge status={a.status} />,
          isPackageSession: !!a.customerPackageId,
          onClick: onOpenAppointment ? () => onOpenAppointment(a.id) : undefined,
          sales: bills,
          billNote: a.customerPackageId
            ? "Sessão de pacote: a cobrança está na venda do pacote."
            : money && a.status === "COMPLETED" && bills.length === 0
              ? "Concluído sem venda lançada."
              : undefined,
        };
      }),
      ...(sales ?? []).map(
        (s): Entry => ({
          key: `s-${s.id}`,
          kind: "sale",
          merged: isMerged(s),
          sort: `${s.saleDate} ${s.createdAt.slice(11, 16)}`,
          date: s.saleDate,
          title: saleTitle(s),
          detail: formatShortDatePtBR(s.saleDate),
          sales: [s],
        })
      ),
      ...records.map(
        (r): Entry => ({
          key: `r-${r.id}`,
          kind: "record",
          sort: `${r.date} ${r.createdAt.slice(11, 16)}`,
          date: r.date,
          title: `Acompanhamento${r.photos.length ? ` · ${r.photos.length} foto(s)` : ""}`,
          detail: [formatShortDatePtBR(r.date), r.notes].filter(Boolean).join(" · "),
          sales: [],
        })
      ),
    ];
    return list.sort((a, b) => b.sort.localeCompare(a.sort));
  }, [appointments, sales, records, money, onOpenAppointment]);

  const openSales = (sales ?? []).filter((s) => s.status === "open");
  const totalOpen = openSales.reduce((sum, s) => sum + openAmount(s), 0);
  const totalPaid = (sales ?? []).filter((s) => s.status !== "cancelled").reduce((sum, s) => sum + s.paidCents, 0);
  const done = appointments.filter((a) => a.status === "COMPLETED").length;

  const filters: { value: Filter; label: string }[] = [
    { value: "all", label: "Tudo" },
    ...(money ? [{ value: "open" as const, label: "Falta pagar" }] : []),
    { value: "appointment", label: "Atendimentos" },
    ...(money ? [{ value: "sale" as const, label: "Compras" }] : []),
    ...(records.length ? [{ value: "record" as const, label: "Acompanhamento" }] : []),
  ];
  const active = filters.some((f) => f.value === filter) ? filter : "all";

  const visible = entries.filter((e) => {
    if (active === "all") return !e.merged;
    if (active === "open") return !e.merged && e.sales.some((s) => s.status === "open");
    return e.kind === active;
  });
  const groups: [string, Entry[]][] = [];
  for (const entry of visible.slice(0, limit)) {
    const month = entry.date.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last && last[0] === month) last[1].push(entry);
    else groups.push([month, [entry]]);
  }

  return (
    <div className="space-y-4">
      {money ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <StatTile label="Falta pagar" value={formatBRL(totalOpen)} tone={totalOpen > 0 ? "warn" : undefined} />
          <StatTile label="Já pagou" value={formatBRL(totalPaid)} />
          <StatTile label="Atendimentos feitos" value={String(done)} />
        </div>
      ) : null}

      {onAddPending || totalOpen > 0 ? (
        <div className="flex flex-wrap gap-2">
          {totalOpen > 0 ? (
            <a
              href={buildChargeLink(customer.phone, customer.fullName, openSales)}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary !px-3 !py-1.5 text-xs"
            >
              <MessageCircle size={14} /> Cobrar no WhatsApp
            </a>
          ) : null}
          {onAddPending ? (
            <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={onAddPending}>
              <Plus size={14} /> Lançar pendência
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar a comanda">
        {filters.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => {
              setFilter(f.value);
              setLimit(PAGE);
            }}
            aria-pressed={active === f.value}
            className={cn(
              "alvo-cheio rounded-full border px-2.5 py-1 text-xs font-medium transition",
              active === f.value ? "border-brand-forest bg-brand-forest text-brand-ink" : "border-brand-beige text-brand-graphite/70 hover:border-brand-sage"
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="text-sm text-brand-graphite/70">{active === "open" ? "Nada em aberto." : "Nada registrado ainda."}</p>
      ) : (
        <div className="space-y-5">
          {groups.map(([month, list]) => (
            <section key={month}>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-brand-graphite/70">{monthLabel(`${month}-01`)}</p>
              <ol className="relative space-y-2 border-l border-brand-beige pl-5">
                {list.map((entry) => {
                  const Icon = ICON[entry.kind];
                  const head = (
                    <>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-medium text-brand-graphite">
                          <span className="min-w-0 break-words">{entry.title}</span>
                          {entry.isPackageSession ? <Layers size={13} className="shrink-0 text-brand-moss" aria-label="Sessão de pacote" /> : null}
                        </span>
                        <span className="line-clamp-2 text-xs text-brand-graphite/70">{entry.detail}</span>
                      </span>
                      {entry.badge}
                    </>
                  );
                  return (
                    <li key={entry.key} className="relative">
                      <span className="absolute -left-[29px] top-3 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-brand-beige bg-white text-brand-moss">
                        <Icon size={10} strokeWidth={2} aria-hidden="true" />
                      </span>
                      <div className={cn("rounded-xl border border-brand-beige px-4 py-3 transition", entry.onClick && "hover:border-brand-moss")}>
                        {entry.onClick ? (
                          <button type="button" onClick={entry.onClick} className="flex w-full items-center justify-between gap-3 text-left text-sm">
                            {head}
                          </button>
                        ) : (
                          <div className="flex items-center justify-between gap-3 text-sm">{head}</div>
                        )}
                        {entry.sales.map((s) => (
                          <SaleBill key={s.id} sale={s} payments={paymentsBySale.get(s.id) ?? []} onReceive={onReceive} />
                        ))}
                        {entry.billNote && entry.sales.length === 0 ? (
                          <p className="mt-2 text-xs text-brand-graphite/70">{entry.billNote}</p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          {visible.length > limit ? (
            <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="alvo-toque text-sm font-medium text-brand-moss hover:underline">
              Mostrar mais ({visible.length - limit})
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function CustomerTabCard(props: CustomerTabProps) {
  return (
    <Card className="p-5">
      <h3 className="mb-4 flex items-center gap-2 font-serif text-lg text-brand-forest">
        <ReceiptText size={18} strokeWidth={1.75} className="text-brand-moss" aria-hidden="true" />
        Comanda
      </h3>
      <CustomerTab {...props} />
    </Card>
  );
}

/** A comanda por cima de outra tela (Novo agendamento). Só para o administrador: mostra dinheiro. */
export function CustomerTabModal({
  customer,
  open,
  onClose,
  onChanged,
}: {
  customer: { id: string; fullName: string; phone: string } | null;
  open: boolean;
  onClose: () => void;
  /** Recebeu algum pagamento por aqui. */
  onChanged: () => void;
}) {
  const [data, setData] = useState<{ appointments: AppointmentWithRelations[]; sales: Sale[]; payments: SalePayment[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [receiving, setReceiving] = useState<Sale | null>(null);
  const [version, setVersion] = useState(0);
  const customerId = customer?.id;

  useEffect(() => {
    if (!open || !customerId) return;
    let alive = true;
    setFailed(false);
    Promise.all([getCustomerAppointmentsAction(customerId), getCustomerTabAction(customerId)]).then(
      ([appointments, tab]) => alive && setData({ appointments, ...tab }),
      () => alive && setFailed(true)
    );
    return () => {
      alive = false;
    };
  }, [open, customerId, version]);

  // Trocou de cliente: não mostra a comanda da anterior enquanto a nova carrega.
  useEffect(() => setData(null), [customerId]);

  return (
    <>
      <Modal open={open && !!customer} onClose={onClose} title={`Comanda de ${customer?.fullName ?? ""}`} widthClassName="max-w-2xl">
        {failed ? (
          <p role="alert" className="text-sm text-red-600">Não deu para carregar a comanda. Feche e tente de novo.</p>
        ) : customer && data ? (
          <CustomerTab customer={customer} {...data} onReceive={setReceiving} />
        ) : (
          <p role="status" className="text-sm text-brand-graphite/70">Carregando...</p>
        )}
      </Modal>
      <ReceivePaymentModal
        sale={receiving}
        onClose={() => setReceiving(null)}
        onCompleted={() => {
          setReceiving(null);
          setVersion((n) => n + 1);
          onChanged();
        }}
      />
    </>
  );
}

/** Aviso de conta em aberto: de qual atendimento, de que dia e quanto falta. */
export function OpenSalesNotice({ sales, children }: { sales: Sale[]; children?: React.ReactNode }) {
  if (sales.length === 0) return null;
  const shown = [...sales].sort((a, b) => a.saleDate.localeCompare(b.saleDate));
  const total = sales.reduce((sum, s) => sum + openAmount(s), 0);
  return (
    <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <p className="flex items-center gap-2 font-medium">
        <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
        <span>
          Ficou faltando pagar <strong className="valor-sensivel tabular-nums">{formatBRL(total)}</strong>
        </span>
      </p>
      <ul className="mt-1.5 space-y-1 pl-6">
        {shown.map((s) => (
          <li key={s.id} className="break-words">
            <span className="valor-sensivel tabular-nums">{formatBRL(openAmount(s))}</span> de {saleTitle(s)}, em {formatShortDatePtBR(s.saleDate)}
            {s.paidCents > 0 ? <span className="valor-sensivel"> (já pagou {formatBRL(s.paidCents)})</span> : null}
          </li>
        ))}
      </ul>
      {children ? <div className="mt-2 flex flex-wrap gap-2 pl-6">{children}</div> : null}
    </div>
  );
}
