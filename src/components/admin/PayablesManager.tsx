"use client";

import { reportFailure } from "@/lib/panel/problems";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Pencil, Plus, Repeat, RotateCcw, Search, XCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input, Select, Textarea, FieldLabel } from "@/components/ui/Field";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { SwipeRow } from "@/components/admin/SwipeRow";
import { EmptyState } from "@/components/admin/EmptyState";
import { StatTile } from "@/components/admin/FinanceBadges";
import {
  cancelPayableAction,
  createPayableAction,
  payPayableAction,
  savePayableAction,
  saveRecurringBillAction,
  undoPayablePaymentAction,
} from "@/lib/actions/admin/finance";
import { useFinanceOptions } from "@/components/admin/FinanceOptionsProvider";
import { formatBRL } from "@/lib/utils/money";
import { diffInCalendarDays, formatShortDatePtBR, formatWeekdayPtBR, todayDateStr } from "@/lib/utils/date-format";
import { cn } from "@/lib/utils/cn";
import type { Payable, PayableKind, PaymentMethod, RecurringBill } from "@/types";
import { BANK_METHODS, PAYMENT_SOURCES, PAYMENT_SOURCE_LABELS, methodForSource, type PaymentSource } from "@/lib/finance/source";

const KINDS: { value: PayableKind; title: string; single: string; short: string; hint: string }[] = [
  { value: "fixa", title: "Contas fixas", single: "Conta fixa", short: "Fixa", hint: "Repetem todo mês: luz, água, aluguel, internet." },
  { value: "variavel", title: "Despesas variáveis", single: "Despesa variável", short: "Variável", hint: "Material, conserto, compras e gastos do dia a dia." },
  { value: "investimento", title: "Reforma e investimento", single: "Reforma e investimento", short: "Reforma / investimento", hint: "Obra, móveis, equipamentos." },
];
const kindInfo = (kind: PayableKind) => KINDS.find((k) => k.value === kind) ?? KINDS[1];

type Situation = "paid" | "overdue" | "today" | "soon" | "open" | "cancelled";

function situationOf(p: Payable, today: string): Situation {
  if (p.status === "paid") return "paid";
  if (p.status === "cancelled") return "cancelled";
  if (p.dueDate < today) return "overdue";
  if (p.dueDate === today) return "today";
  return diffInCalendarDays(p.dueDate, today) <= 3 ? "soon" : "open";
}

const SITUATION_STYLE: Record<Situation, { bar: string; chip: string; label: string }> = {
  overdue: { bar: "bg-red-500", chip: "bg-red-50 text-red-700", label: "Atrasada" },
  today: { bar: "bg-amber-500", chip: "bg-amber-100 text-amber-900", label: "Vence hoje" },
  soon: { bar: "bg-amber-300", chip: "bg-amber-50 text-amber-800", label: "Vence logo" },
  open: { bar: "bg-brand-beige", chip: "bg-brand-cream text-brand-graphite/80", label: "A pagar" },
  paid: { bar: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-800", label: "Paga" },
  cancelled: { bar: "bg-brand-graphite/20", chip: "bg-brand-graphite/10 text-brand-graphite/70", label: "Cancelada" },
};

function dueText(p: Payable, today: string): string {
  if (p.status === "paid") return p.paidOn ? `paga em ${formatShortDatePtBR(p.paidOn)}` : "paga";
  const days = diffInCalendarDays(p.dueDate, today);
  const date = `${formatShortDatePtBR(p.dueDate)} (${formatWeekdayPtBR(p.dueDate)})`;
  if (p.status === "cancelled") return `vencia ${date}`;
  if (days < 0) return `venceu há ${-days} dia${days === -1 ? "" : "s"} · ${date}`;
  if (days === 0) return `vence hoje · ${date}`;
  if (days === 1) return `vence amanhã · ${date}`;
  return `vence em ${days} dias · ${date}`;
}

function shiftMonth(month: string, delta: number) {
  const d = new Date(`${month.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
}

function monthLabel(month: string) {
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month.slice(0, 7)}-01T12:00:00Z`));
}

const remaining = (p: Payable) => p.amountCents - p.paidCents;

interface PayablesManagerProps {
  payables: Payable[];
  recurringBills: RecurringBill[];
  /** "YYYY-MM-01" do mês na tela. */
  month: string;
  today: string;
}

export function PayablesManager({ payables, recurringBills, month, today }: PayablesManagerProps) {
  const fin = useFinanceOptions();
  const router = useRouter();
  const [tab, setTab] = useState<"contas" | "fixas">("contas");
  const [kindFilter, setKindFilter] = useState<PayableKind | "todas">("todas");
  const [query, setQuery] = useState("");
  const [paying, setPaying] = useState<Payable | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Payable | null>(null);
  const [editingBill, setEditingBill] = useState<RecurringBill | "new" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const currentMonth = today.slice(0, 7);
  const monthKey = month.slice(0, 7);

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("pt-BR");
    return payables.filter(
      (p) =>
        (kindFilter === "todas" || p.kind === kindFilter) &&
        (!q || [p.description, p.supplier, fin.categoryLabel(p.category)].some((t) => t?.toLocaleLowerCase("pt-BR").includes(q)))
    );
  }, [payables, kindFilter, query, fin]);

  const inMonth = visible.filter((p) => p.dueDate.slice(0, 7) === monthKey && p.status !== "cancelled");
  const urgent = visible.filter((p) => p.status === "open" && p.dueDate <= today);
  const urgentIds = new Set(urgent.map((p) => p.id));
  const totalMonth = inMonth.reduce((s, p) => s + p.amountCents, 0);
  const paidMonth = inMonth.reduce((s, p) => s + p.paidCents, 0);
  const openAll = visible.filter((p) => p.status === "open");
  const overdue = openAll.filter((p) => p.dueDate < today);

  async function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setActionError(null);
    const result = await action();
    if (!result.ok) setActionError(result.error ?? "Erro.");
    else router.refresh();
  }

  function goTo(target: string) {
    router.push(target === currentMonth ? "/admin/contas-a-pagar" : `/admin/contas-a-pagar?mes=${target}`);
  }

  function row(p: Payable, showKind = false) {
    const situation = situationOf(p, today);
    const style = SITUATION_STYLE[situation];
    return (
      <li key={p.id}>
        <SwipeRow
          right={p.status === "open" ? { label: "Dar baixa", icon: CheckCircle2, tone: "leaf", onTrigger: () => setPaying(p) } : undefined}
          left={p.status === "open" ? { label: "Editar", icon: Pencil, onTrigger: () => setEditing(p) } : undefined}
        >
          <div className={cn("relative overflow-hidden rounded-2xl border border-brand-beige bg-white p-4 pl-5 text-sm", situation === "cancelled" && "opacity-60")}>
            <span className={cn("absolute inset-y-0 left-0 w-1.5", style.bar)} aria-hidden="true" />
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-brand-graphite">{p.description}</p>
                  {p.installmentTotal ? (
                    <span className="rounded-full bg-brand-cream px-2 py-0.5 text-xs font-semibold tabular-nums text-brand-graphite/80">
                      parcela {p.installmentNo}/{p.installmentTotal}
                    </span>
                  ) : null}
                  <span className={cn("inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium", style.chip)}>{style.label}</span>
                  {showKind ? <span className="text-xs text-brand-graphite/70">{kindInfo(p.kind).short}</span> : null}
                  {p.recurringBillId ? <Repeat size={13} className="text-brand-moss" aria-label="Conta fixa" /> : null}
                </div>
                <p className={cn("mt-0.5 text-xs", situation === "overdue" ? "font-medium text-red-700" : "text-brand-graphite/70")}>
                  {dueText(p, today)}
                </p>
                <p className="mt-0.5 text-xs text-brand-graphite/70">
                  {fin.categoryLabel(p.category)}
                  {p.supplier ? ` · ${p.supplier}` : ""}
                  {p.paymentMethod ? ` · ${paidWith(p.paymentMethod, fin.methodLabel)}` : ""}
                </p>
                {p.status === "open" && p.paidCents > 0 ? (
                  <p className="mt-0.5 text-xs font-medium text-brand-graphite/80">
                    Pago {formatBRL(p.paidCents)} · falta {formatBRL(remaining(p))}
                  </p>
                ) : null}
                {p.status === "paid" && p.originalAmountCents != null && p.originalAmountCents !== p.amountCents ? (
                  <p className="mt-0.5 text-xs text-brand-graphite/70">Valor previsto {formatBRL(p.originalAmountCents)}</p>
                ) : null}
                {p.notes ? <p className="mt-1 text-xs text-brand-graphite/70">{p.notes}</p> : null}
              </div>
              <p className="valor-sensivel text-base font-semibold tabular-nums text-brand-graphite">{formatBRL(p.amountCents)}</p>
            </div>
            {p.status !== "cancelled" ? (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-brand-beige/70 pt-3">
                {p.status === "open" ? (
                  <>
                    <Button className="!px-3 !py-1.5 text-xs" onClick={() => setPaying(p)}>
                      <CheckCircle2 size={14} /> Dar baixa
                    </Button>
                    <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => setEditing(p)}>
                      <Pencil size={14} /> Editar
                    </Button>
                    {p.paidCents > 0 ? (
                      <Button
                        variant="ghost"
                        className="!px-3 !py-1.5 text-xs"
                        onClick={() => {
                          if (confirm("Desfazer o último pagamento? O valor volta para o saldo.")) void run(() => undoPayablePaymentAction(p.id));
                        }}
                      >
                        <RotateCcw size={14} /> Desfazer último pagamento
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        className="!px-3 !py-1.5 text-xs"
                        onClick={() => {
                          if (confirm(`Cancelar a conta "${p.description}"? Ela some das contas a pagar.`)) void run(() => cancelPayableAction(p.id));
                        }}
                      >
                        <XCircle size={14} /> Cancelar conta
                      </Button>
                    )}
                  </>
                ) : (
                  <Button
                    variant="ghost"
                    className="!px-3 !py-1.5 text-xs"
                    onClick={() => {
                      if (confirm("Desfazer a baixa? O valor volta para o saldo e a conta fica em aberto de novo.")) {
                        void run(() => undoPayablePaymentAction(p.id));
                      }
                    }}
                  >
                    <RotateCcw size={14} /> Desfazer baixa
                  </Button>
                )}
              </div>
            ) : null}
          </div>
        </SwipeRow>
      </li>
    );
  }

  const order = (a: Payable, b: Payable) => {
    const rank = (p: Payable) => (p.status === "open" ? 0 : p.status === "paid" ? 1 : 2);
    return rank(a) - rank(b) || a.dueDate.localeCompare(b.dueDate);
  };

  return (
    <div className="space-y-5">
      <div className="grid w-full grid-cols-2 gap-1.5 rounded-xl bg-white p-1 sm:w-96">
        {(
          [
            ["contas", "Contas do mês"],
            ["fixas", "Cadastro de contas fixas"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            aria-pressed={tab === value}
            className={cn(
              "alvo-cheio rounded-lg px-3 py-2 text-sm font-medium transition",
              tab === value ? "bg-brand-forest text-brand-ink" : "text-brand-graphite/70 hover:bg-brand-cream"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "contas" ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-2xl border border-brand-beige bg-white p-1 shadow-softer">
              <button
                type="button"
                onClick={() => goTo(shiftMonth(month, -1))}
                className="alvo-toque rounded-xl p-2 text-brand-graphite/70 hover:bg-brand-cream"
                aria-label="Mês anterior"
              >
                <ChevronLeft size={18} />
              </button>
              <h2 className="min-w-[11rem] text-center font-serif text-lg capitalize text-brand-forest" aria-live="polite">
                {monthLabel(month)}
              </h2>
              <button
                type="button"
                onClick={() => goTo(shiftMonth(month, 1))}
                className="alvo-toque rounded-xl p-2 text-brand-graphite/70 hover:bg-brand-cream"
                aria-label="Próximo mês"
              >
                <ChevronRight size={18} />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {monthKey !== currentMonth ? (
                <Button variant="secondary" onClick={() => goTo(currentMonth)}>
                  Voltar para o mês atual
                </Button>
              ) : null}
              <Button onClick={() => setCreating(true)} data-guia="lancar-conta">
                <Plus size={16} /> Lançar conta
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Contas do mês" value={formatBRL(totalMonth)} hint={`${inMonth.length} conta(s)`} />
            <StatTile label="Já pago" value={formatBRL(paidMonth)} tone="in" />
            <StatTile
              label="Falta pagar"
              value={formatBRL(openAll.reduce((s, p) => s + remaining(p), 0))}
              hint={`${openAll.length} conta(s)`}
              tone="warn"
            />
            <StatTile
              label="Atrasadas"
              value={formatBRL(overdue.reduce((s, p) => s + remaining(p), 0))}
              hint={`${overdue.length} conta(s)`}
              tone={overdue.length ? "out" : undefined}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {([["todas", "Todas"], ...KINDS.map((k) => [k.value, k.title])] as [PayableKind | "todas", string][]).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setKindFilter(value)}
                aria-pressed={kindFilter === value}
                className={cn(
                  "alvo-cheio rounded-full border px-3 py-1.5 text-xs font-medium transition",
                  kindFilter === value ? "border-brand-forest bg-brand-forest text-brand-ink" : "border-brand-beige bg-white text-brand-graphite/70 hover:border-brand-moss"
                )}
              >
                {label}
              </button>
            ))}
            <label className="relative ml-auto w-full sm:w-64">
              <span className="sr-only">Buscar conta</span>
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-graphite/70" aria-hidden="true" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar descrição ou empresa" className="!pl-9" />
            </label>
          </div>

          {actionError ? <p className="text-sm text-red-600">{actionError}</p> : null}

          {urgent.length > 0 ? (
            <section className="space-y-2 rounded-2xl border border-red-200 bg-red-50/60 p-3 sm:p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-red-800">
                <AlertTriangle size={16} aria-hidden="true" /> Atrasadas e vencendo hoje
              </h3>
              <ul data-cascata className="space-y-2">
                {[...urgent].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((p) => row(p, true))}
              </ul>
            </section>
          ) : null}

          {KINDS.filter((k) => kindFilter === "todas" || kindFilter === k.value).map((k) => {
            const items = visible.filter((p) => p.kind === k.value && !urgentIds.has(p.id)).sort(order);
            const live = items.filter((p) => p.status !== "cancelled");
            const paid = live.reduce((s, p) => s + p.paidCents, 0);
            const left = live.filter((p) => p.status === "open").reduce((s, p) => s + remaining(p), 0);
            return (
              <section key={k.value} className="space-y-2">
                <div className="flex flex-wrap items-end justify-between gap-2 border-b border-brand-beige pb-2">
                  <div>
                    <h3 className="font-serif text-lg text-brand-forest">{k.title}</h3>
                    <p className="text-xs text-brand-graphite/70">{k.hint}</p>
                  </div>
                  {live.length ? (
                    <p className="valor-sensivel text-xs text-brand-graphite/70">
                      Pago <strong className="text-emerald-800">{formatBRL(paid)}</strong> · falta{" "}
                      <strong className="text-amber-800">{formatBRL(left)}</strong>
                    </p>
                  ) : null}
                </div>
                {items.length === 0 ? (
                  <p className="px-1 py-2 text-sm text-brand-graphite/70">
                    {urgent.some((p) => p.kind === k.value) ? "As deste tipo estão lá em cima, nas atrasadas." : "Nenhuma conta deste tipo no mês."}
                  </p>
                ) : (
                  <ul data-cascata className="space-y-2">
                    {items.map((p) => row(p))}
                  </ul>
                )}
              </section>
            );
          })}
        </>
      ) : (
        <>
          <Button onClick={() => setEditingBill("new")}>
            <Plus size={16} /> Nova conta fixa
          </Button>
          <p className="text-sm text-brand-graphite/70">
            Cada conta fixa ativa vira uma conta a pagar no mês, com o vencimento no dia escolhido, e aparece em{" "}
            <strong>Contas do mês</strong> quando o mês chega. O valor é uma estimativa: ao dar baixa, você ajusta para o valor da
            fatura. Para parar de gerar, desmarque “Ativa”.
          </p>
          {recurringBills.length === 0 ? (
            <div className="rounded-2xl border border-brand-beige bg-white">
              <EmptyState title="Nenhuma conta fixa" hint="Cadastre água, luz, aluguel, internet..." />
            </div>
          ) : (
            <ul className="space-y-2">
              {recurringBills.map((b) => (
                <li
                  key={b.id}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-beige bg-white p-4 text-sm",
                    !b.isActive && "opacity-60"
                  )}
                >
                  <div className="min-w-0">
                    <p className="font-medium text-brand-graphite">
                      {b.description} {!b.isActive ? <span className="text-xs font-normal">(pausada)</span> : null}
                    </p>
                    <p className="text-xs text-brand-graphite/70">
                      {fin.categoryLabel(b.category)}
                      {b.supplier ? ` · ${b.supplier}` : ""} · vence todo dia {b.dueDay}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="valor-sensivel font-medium tabular-nums text-brand-graphite">~ {formatBRL(b.amountCents)}</span>
                    <Button variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => setEditingBill(b)}>
                      <Pencil size={14} /> Editar
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <PayModal
        payable={paying}
        onClose={() => setPaying(null)}
        onDone={() => {
          setPaying(null);
          router.refresh();
        }}
      />
      <NewPayableModal
        open={creating}
        onClose={() => setCreating(false)}
        onDone={() => {
          setCreating(false);
          router.refresh();
        }}
      />
      <EditPayableModal
        payable={editing}
        onClose={() => setEditing(null)}
        onDone={() => {
          setEditing(null);
          router.refresh();
        }}
      />
      <RecurringBillModal
        bill={editingBill}
        onClose={() => setEditingBill(null)}
        onDone={() => {
          setEditingBill(null);
          router.refresh();
        }}
      />
    </div>
  );
}

const defaultSource = (method: PaymentMethod): PaymentSource =>
  method === "dinheiro" ? "caixa" : method === "cartao_credito" ? "cartao_proprio" : "banco";

/** Conta paga: a forma diz a origem (o "Dar baixa" só deixa combinações certas). */
function paidWith(method: PaymentMethod, methodLabel: (m: PaymentMethod) => string) {
  const source = defaultSource(method);
  return source === "banco" ? `${PAYMENT_SOURCE_LABELS.banco} (${methodLabel(method)})` : PAYMENT_SOURCE_LABELS[source];
}

function SourcePicker({
  id,
  source,
  bankMethod,
  onSource,
  onBankMethod,
}: {
  id: string;
  source: PaymentSource;
  bankMethod: PaymentMethod;
  onSource: (s: PaymentSource) => void;
  onBankMethod: (m: PaymentMethod) => void;
}) {
  const fin = useFinanceOptions();
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-sm font-medium text-brand-graphite">De onde saiu o dinheiro?</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {PAYMENT_SOURCES.map((s) => (
          <button
            key={s.value}
            type="button"
            onClick={() => onSource(s.value)}
            aria-pressed={source === s.value}
            className={cn(
              "rounded-xl border p-3 text-left text-sm transition",
              source === s.value ? "border-brand-forest bg-brand-forest/10" : "border-brand-beige bg-white hover:border-brand-moss"
            )}
          >
            <span className="block font-medium text-brand-graphite">{s.label}</span>
            <span className="mt-0.5 block text-xs text-brand-graphite/70">{s.hint}</span>
          </button>
        ))}
      </div>
      {source === "banco" ? (
        <div className="sm:w-1/2">
          <FieldLabel htmlFor={id}>Como pagou</FieldLabel>
          <Select id={id} value={bankMethod} onChange={(e) => onBankMethod(e.target.value as PaymentMethod)}>
            {BANK_METHODS.map((m) => (
              <option key={m} value={m}>
                {m === "outro" ? "Boleto / transferência / outro" : fin.methodLabel(m)}
              </option>
            ))}
          </Select>
        </div>
      ) : source === "caixa" ? (
        <p className="text-xs text-brand-graphite/70">Sai como dinheiro e entra no fechamento do caixa do dia.</p>
      ) : (
        <p className="text-xs text-brand-graphite/70">
          Desconta do saldo do mês agora, sem mexer no caixa do dia. Quando a fatura do cartão chegar, não lance de novo.
        </p>
      )}
    </fieldset>
  );
}

function ReserveCheckbox({ id, checked, onChange }: { id: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex items-start gap-2 rounded-xl bg-brand-cream/50 p-3 text-sm text-brand-graphite">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-brand-beige" />
      <span>
        Paguei com o <strong>saldo do mês anterior</strong> (dinheiro guardado no banco)
        <span className="block text-xs text-brand-graphite/70">
          O saldo total desconta do mesmo jeito. No extrato, ela não pesa no resultado do mês (atendimentos − despesas).
        </span>
      </span>
    </label>
  );
}

function PayModal({ payable, onClose, onDone }: { payable: Payable | null; onClose: () => void; onDone: () => void }) {
  const fin = useFinanceOptions();
  const [amount, setAmount] = useState<number | null>(null);
  const [source, setSource] = useState<PaymentSource>("banco");
  const [bankMethod, setBankMethod] = useState<PaymentMethod>("pix");
  const [date, setDate] = useState(todayDateStr());
  const [fromReserve, setFromReserve] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const left = payable ? remaining(payable) : 0;
  const extra = amount && amount > left ? amount - left : 0;
  // Muito acima do que falta costuma ser zero a mais, não juros: pede um segundo clique.
  const suspicious = extra > left / 2;
  const [confirmHigh, setConfirmHigh] = useState(false);

  useEffect(() => setConfirmHigh(false), [amount]);

  useEffect(() => {
    if (!payable) return;
    setAmount(remaining(payable));
    setSource(defaultSource(fin.pickMethod()));
    setBankMethod(methodForSource("banco", fin.pickMethod()));
    setDate(todayDateStr());
    setFromReserve(false);
    setError(null);
  }, [payable, fin]);

  async function handleSubmit(settle: boolean) {
    if (!payable || !amount) return setError("Informe o valor pago.");
    if (settle && suspicious && !confirmHigh) return setConfirmHigh(true);
    setBusy(true);
    try {
      const method = methodForSource(source, bankMethod);
      const reserve = source !== "cartao_proprio" && fromReserve;
      const result = await payPayableAction({ id: payable.id, amountCents: amount, method, date, settle, fromReserve: reserve, source });
      if (!result.ok) return setError(result.error ?? "Erro ao dar baixa.");
      onDone();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!payable} onClose={onClose} title="Dar baixa na conta">
      {payable ? (
        <div className="space-y-4">
          <p className="text-sm text-brand-graphite/80">
            <strong>{payable.description}</strong>
            {payable.installmentTotal ? ` (parcela ${payable.installmentNo}/${payable.installmentTotal})` : ""} · vence{" "}
            {formatShortDatePtBR(payable.dueDate)}
            {payable.paidCents > 0 ? (
              <>
                <br />
                Já pago {formatBRL(payable.paidCents)} de {formatBRL(payable.amountCents)} · falta {formatBRL(left)}
              </>
            ) : null}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel htmlFor="pay-amount">Valor pago</FieldLabel>
              <MoneyInput id="pay-amount" value={amount} allowEmpty onChange={setAmount} />
            </div>
            <div>
              <FieldLabel htmlFor="pay-date">Pago em</FieldLabel>
              <Input id="pay-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <SourcePicker id="pay-method" source={source} bankMethod={bankMethod} onSource={setSource} onBankMethod={setBankMethod} />
          {source !== "cartao_proprio" ? <ReserveCheckbox id="pay-reserve" checked={fromReserve} onChange={setFromReserve} /> : null}
          <p className="text-xs text-brand-graphite/70">
            Já pagou antes e só está lançando agora? Coloque a data em que pagou. <strong>Pagamento parcial</strong>: a conta
            continua em aberto com o que faltar. <strong>Dar baixa</strong>: encerra a conta, e o total pago vira o valor final
            (com juros ou desconto).
          </p>
          {extra > 0 ? (
            <p className="rounded-xl border border-brand-gold/40 bg-brand-gold/10 p-3 text-sm text-brand-graphite">
              Você está pagando <strong>{formatBRL(extra)} a mais</strong> do que falta ({formatBRL(left)}).{" "}
              {confirmHigh
                ? "Confira o valor. Se estiver certo, clique de novo em Dar baixa."
                : "Se foram juros ou multa, está certo; senão, corrija o valor."}
            </p>
          ) : null}
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="ghost" onClick={onClose}>
              Voltar
            </Button>
            <Button variant="secondary" onClick={() => handleSubmit(false)} disabled={busy || !amount || amount >= left}>
              Pagamento parcial
            </Button>
            <Button onClick={() => handleSubmit(true)} disabled={busy}>
              {busy ? "Salvando..." : confirmHigh ? `Sim, paguei ${formatBRL(amount ?? 0)}` : "Dar baixa"}
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

function KindPicker({ value, onChange }: { value: PayableKind; onChange: (k: PayableKind) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-brand-graphite">Tipo</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            onClick={() => onChange(k.value)}
            aria-pressed={value === k.value}
            className={cn(
              "rounded-xl border p-3 text-left text-sm transition",
              value === k.value ? "border-brand-forest bg-brand-forest/10" : "border-brand-beige bg-white hover:border-brand-moss"
            )}
          >
            <span className="block font-medium text-brand-graphite">{k.single}</span>
            <span className="mt-0.5 block text-xs text-brand-graphite/70">{k.hint}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const INSTALLMENT_CHOICES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 18, 24];

function NewPayableModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const fin = useFinanceOptions();
  const [kind, setKind] = useState<PayableKind>("variavel");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState(() => fin.pickCategory("outros"));
  const [supplier, setSupplier] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [dueDate, setDueDate] = useState(todayDateStr());
  const [installments, setInstallments] = useState(1);
  const [notes, setNotes] = useState("");
  const [paidNow, setPaidNow] = useState(false);
  const [source, setSource] = useState<PaymentSource>("banco");
  const [bankMethod, setBankMethod] = useState<PaymentMethod>("pix");
  const [paidOn, setPaidOn] = useState(todayDateStr());
  const [fromReserve, setFromReserve] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKind("variavel");
    setDescription("");
    setCategory(fin.pickCategory("outros"));
    setSupplier("");
    setAmount(null);
    setDueDate(todayDateStr());
    setInstallments(1);
    setNotes("");
    setPaidNow(false);
    setSource(defaultSource(fin.pickMethod()));
    setBankMethod(methodForSource("banco", fin.pickMethod()));
    setPaidOn(todayDateStr());
    setFromReserve(false);
    setError(null);
  }, [open, fin]);

  const parcelado = kind !== "fixa" && installments > 1;
  const dueDay = Number(dueDate.slice(8, 10)) || 1;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (amount == null) return setError("Informe o valor.");
    setBusy(true);
    try {
      const result = await createPayableAction({
        kind,
        description,
        category,
        supplier: supplier || null,
        amountCents: amount,
        dueDate,
        notes: notes || null,
        installments: kind === "fixa" ? 1 : installments,
        paidNow,
        method: paidNow ? methodForSource(source, bankMethod) : null,
        paidOn: paidNow ? paidOn : null,
        fromReserve: paidNow && source !== "cartao_proprio" && fromReserve,
        source: paidNow ? source : null,
      });
      if (!result.ok) return setError(result.error ?? "Erro ao salvar.");
      onDone();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Lançar conta" widthClassName="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        <KindPicker value={kind} onChange={setKind} />
        <div>
          <FieldLabel htmlFor="np-desc">Descrição</FieldLabel>
          <Input
            id="np-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={kind === "fixa" ? "Ex.: Energia elétrica" : kind === "investimento" ? "Ex.: Reforma do lavatório" : "Ex.: Material de limpeza"}
            required
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="np-cat">Categoria</FieldLabel>
            <Select id="np-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              {fin.categoryChoices(category).map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </Select>
            <CardFeeCategoryHint category={category} />
          </div>
          <div>
            <FieldLabel htmlFor="np-sup">Empresa / fornecedor (opcional)</FieldLabel>
            <Input id="np-sup" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder={kind === "fixa" ? "Ex.: CPFL" : undefined} />
          </div>
          <div>
            <FieldLabel htmlFor="np-amount">{parcelado ? "Valor de cada parcela" : kind === "fixa" ? "Valor (média do mês)" : "Valor"}</FieldLabel>
            <MoneyInput id="np-amount" value={amount} allowEmpty onChange={setAmount} />
          </div>
          <div>
            <FieldLabel htmlFor="np-due">{parcelado ? "Vencimento da 1ª parcela" : "Vencimento"}</FieldLabel>
            <Input id="np-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
          </div>
          {kind !== "fixa" ? (
            <div>
              <FieldLabel htmlFor="np-inst">Parcelas</FieldLabel>
              <Select id="np-inst" value={installments} onChange={(e) => setInstallments(Number(e.target.value))}>
                {INSTALLMENT_CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? "À vista (1 vez)" : `${n}x`}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
        </div>
        {kind === "fixa" ? (
          <p className="rounded-xl bg-brand-cream/50 p-3 text-sm text-brand-graphite/80">
            <Repeat size={14} className="mr-1 inline text-brand-moss" aria-hidden="true" />
            Repete todo mês, com vencimento no dia <strong>{dueDay}</strong>. Cada mês aparece na lista do próprio mês. Para
            mudar ou parar, use “Cadastro de contas fixas”.
          </p>
        ) : parcelado && amount ? (
          <p className="rounded-xl bg-brand-cream/50 p-3 text-sm text-brand-graphite/80">
            {installments}x de <strong>{formatBRL(amount)}</strong> = {formatBRL(amount * installments)}. Cada parcela aparece no
            mês em que vence, todo dia {dueDay}.
          </p>
        ) : null}
        <div>
          <FieldLabel htmlFor="np-notes">Observações (opcional)</FieldLabel>
          <Textarea id="np-notes" rows={2} className="!min-h-0" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <div className="space-y-3 rounded-2xl border border-brand-beige p-3">
          <label className="flex items-center gap-2 text-sm font-medium text-brand-graphite">
            <input type="checkbox" checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} className="h-4 w-4 rounded border-brand-beige" />
            {parcelado ? "A 1ª parcela já está paga" : "Já está paga"}
          </label>
          {paidNow ? (
            <>
              <div className="sm:w-1/2">
                <FieldLabel htmlFor="np-paidon">Pago em</FieldLabel>
                <Input id="np-paidon" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
              </div>
              <SourcePicker id="np-method" source={source} bankMethod={bankMethod} onSource={setSource} onBankMethod={setBankMethod} />
              {source !== "cartao_proprio" ? <ReserveCheckbox id="np-reserve" checked={fromReserve} onChange={setFromReserve} /> : null}
            </>
          ) : (
            <p className="text-xs text-brand-graphite/70">Fica como “a pagar”. Quando pagar, clique em Dar baixa.</p>
          )}
        </div>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function EditPayableModal({ payable, onClose, onDone }: { payable: Payable | null; onClose: () => void; onDone: () => void }) {
  const fin = useFinanceOptions();
  const [kind, setKind] = useState<PayableKind>("variavel");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState(() => fin.pickCategory("outros"));
  const [supplier, setSupplier] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [dueDate, setDueDate] = useState(todayDateStr());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!payable) return;
    setKind(payable.kind);
    setDescription(payable.description);
    setCategory(payable.category);
    setSupplier(payable.supplier ?? "");
    setAmount(payable.amountCents);
    setDueDate(payable.dueDate);
    setNotes(payable.notes ?? "");
    setError(null);
  }, [payable]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!payable) return;
    if (amount == null) return setError("Informe o valor.");
    setBusy(true);
    try {
      const result = await savePayableAction(payable.id, {
        kind,
        description,
        category,
        supplier: supplier || null,
        amountCents: amount,
        dueDate,
        notes: notes || null,
      });
      if (!result.ok) return setError(result.error ?? "Erro ao salvar.");
      onDone();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!payable} onClose={onClose} title="Editar conta" widthClassName="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        <KindPicker value={kind} onChange={setKind} />
        <div>
          <FieldLabel htmlFor="pf-desc">Descrição</FieldLabel>
          <Input id="pf-desc" value={description} onChange={(e) => setDescription(e.target.value)} required />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="pf-cat">Categoria</FieldLabel>
            <Select id="pf-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              {fin.categoryChoices(category).map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </Select>
            <CardFeeCategoryHint category={category} />
          </div>
          <div>
            <FieldLabel htmlFor="pf-sup">Empresa / fornecedor (opcional)</FieldLabel>
            <Input id="pf-sup" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
          </div>
          <div>
            <FieldLabel htmlFor="pf-amount">Valor</FieldLabel>
            <MoneyInput id="pf-amount" value={amount} allowEmpty onChange={setAmount} />
          </div>
          <div>
            <FieldLabel htmlFor="pf-due">Vencimento</FieldLabel>
            <Input id="pf-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
          </div>
        </div>
        <div>
          <FieldLabel htmlFor="pf-notes">Observações (opcional)</FieldLabel>
          <Textarea id="pf-notes" rows={2} className="!min-h-0" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {payable?.installmentTotal ? (
          <p className="text-xs text-brand-graphite/70">Só esta parcela muda. As outras continuam como estão.</p>
        ) : null}
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RecurringBillModal({ bill, onClose, onDone }: { bill: RecurringBill | "new" | null; onClose: () => void; onDone: () => void }) {
  const fin = useFinanceOptions();
  const editing = bill && bill !== "new" ? bill : null;
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState(() => fin.pickCategory("energia"));
  const [supplier, setSupplier] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [dueDay, setDueDay] = useState("10");
  const [isActive, setIsActive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!bill) return;
    setDescription(editing?.description ?? "");
    setCategory(editing?.category ?? fin.pickCategory("energia"));
    setSupplier(editing?.supplier ?? "");
    setAmount(editing?.amountCents ?? null);
    setDueDay(String(editing?.dueDay ?? 10));
    setIsActive(editing?.isActive ?? true);
    setError(null);
  }, [bill, editing, fin]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const result = await saveRecurringBillAction(editing?.id ?? null, {
        description,
        category,
        supplier: supplier || null,
        amountCents: amount ?? 0,
        dueDay: Number(dueDay),
        isActive,
      });
      if (!result.ok) return setError(result.error ?? "Erro ao salvar.");
      onDone();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!bill} onClose={onClose} title={editing ? "Editar conta fixa" : "Nova conta fixa"}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <FieldLabel htmlFor="rb-desc">Descrição</FieldLabel>
          <Input id="rb-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: Luz" required />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="rb-cat">Categoria</FieldLabel>
            <Select id="rb-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              {fin.categoryChoices(category).map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </Select>
            <CardFeeCategoryHint category={category} />
          </div>
          <div>
            <FieldLabel htmlFor="rb-sup">Empresa (opcional)</FieldLabel>
            <Input id="rb-sup" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Ex.: CPFL" />
          </div>
          <div>
            <FieldLabel htmlFor="rb-amount">Valor médio</FieldLabel>
            <MoneyInput id="rb-amount" value={amount} allowEmpty onChange={setAmount} />
          </div>
          <div>
            <FieldLabel htmlFor="rb-day">Vence todo dia</FieldLabel>
            <Input id="rb-day" type="number" min={1} max={31} inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-brand-graphite">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="h-4 w-4 rounded border-brand-beige" />
          Ativa (gera a conta todo mês)
        </label>
        <p className="text-xs text-brand-graphite/70">
          Mudar aqui vale para os próximos meses. A conta que já está na lista do mês não muda: ajuste o valor ao dar baixa.
        </p>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * A taxa das vendas no cartão já sai do saldo sozinha a cada venda (Configurações > Financeiro):
 * lançar a mesma taxa aqui conta duas vezes.
 */
function CardFeeCategoryHint({ category }: { category: string }) {
  if (category !== "maquininha") return null;
  return (
    <p className="mt-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
      A taxa de cada venda no cartão já é lançada sozinha. Use esta categoria só para o que não vem das vendas, como o
      aluguel da maquininha.
    </p>
  );
}
