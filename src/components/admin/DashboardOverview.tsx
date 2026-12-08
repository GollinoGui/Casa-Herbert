"use client";

import { serviceWithSession } from "@/lib/utils/package-session";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Banknote,
  BellRing,
  CakeSlice,
  Check,
  CheckCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CalendarRange,
  Loader2,
  MessageCircle,
  MoonStar,
  Package,
  Send,
  Settings2,
  Sun,
  Sunrise,
  Target,
  Undo2,
  UserRoundSearch,
  Users,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/Badge";
import { CountUp } from "@/components/admin/CountUp";
import { EmptyState } from "@/components/admin/EmptyState";
import { BotanicalBranch } from "@/components/admin/BotanicalBranch";
import { NowNextCard } from "@/components/admin/NowNextCard";
import { useIsAdmin } from "@/components/admin/PanelUserProvider";
import { cn } from "@/lib/utils/cn";
import { AppointmentDetailModal } from "@/components/admin/AppointmentDetailModal";
import { CalendarView } from "@/components/admin/CalendarView";
import { TaskShortcuts } from "@/components/admin/TaskShortcuts";
import { formatBRL } from "@/lib/utils/money";
import type { DashboardFinance } from "@/lib/data/financials";
import { formatChipDatePtBR, formatLongDatePtBR, formatShortDatePtBR, nowTimeStr, todayDateStr } from "@/lib/utils/date-format";
import { buildCustomerMessage, buildReminderMessage, buildWhatsAppLink } from "@/lib/booking/whatsapp";
import { markReminderSentAction } from "@/lib/actions/admin/reminders";
import { sendReminderAction } from "@/lib/actions/admin/whatsapp";
import { shortTimingLabel } from "@/lib/reminders/rules";
import type { ReminderQueueItem } from "@/lib/data/reminders";
import type { AppointmentWithRelations, Customer, Product, Settings } from "@/types";
import type { AgendaGrid, DashboardBlock, DashboardSection } from "@/lib/panel/preferences";
import type { LapsedCustomer, ReturnDueCustomer, UpcomingBirthday } from "@/lib/data/customers";
import type { CashReminder } from "@/lib/panel/cash-reminder";

interface DashboardStats {
  todayCount: number;
  pendingCount: number;
  confirmedCount: number;
  weekCount: number;
  monthCount: number;
  upcoming: AppointmentWithRelations[];
  todayAppointments: AppointmentWithRelations[];
}

export function DashboardOverview({
  stats,
  finance,
  show,
  order,
  payableDueDays,
  lapsedDays,
  grid,
  templates,
  birthdays,
  lapsed,
  lowStock,
  reminders,
  directWhatsApp,
  returns,
  goal,
  cashReminder,
  cashOpen,
  unfinished,
}: {
  stats: DashboardStats;
  finance: DashboardFinance;
  /** O que o Herbert escolheu ver, em Configurações > Painel e gráficos. */
  show: Record<DashboardBlock, boolean>;
  order: DashboardSection[];
  payableDueDays: number;
  lapsedDays: number;
  grid: AgendaGrid;
  templates: Settings["messageTemplates"] | null;
  birthdays: UpcomingBirthday[];
  lapsed: { total: number; list: LapsedCustomer[] };
  lowStock: Product[];
  reminders: ReminderQueueItem[];
  /** WAHA configurado: "Enviar" manda pelo servidor em vez de abrir o wa.me. */
  directWhatsApp: boolean;
  returns: { total: number; list: ReturnDueCustomer[] };
  goal: { goalCents: number; scheduledCents: number };
  cashReminder: CashReminder | null;
  /** Caixa aberto agora (null para a secretária): troca o atalho "abrir" por "fechar". */
  cashOpen: boolean | null;
  /** Atendimentos que já passaram e ninguém concluiu (vazio para a secretária). */
  unfinished: AppointmentWithRelations[];
}) {
  const router = useRouter();
  const isAdmin = useIsAdmin();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const statCards = [
    { key: "apptToday", label: "Hoje", value: stats.todayCount, icon: CalendarDays },
    { key: "apptPending", label: "Pendentes", value: stats.pendingCount, icon: Clock },
    { key: "apptConfirmed", label: "Confirmados", value: stats.confirmedCount, icon: CheckCircle2 },
    { key: "apptWeek", label: "Próximos 7 dias", value: stats.weekCount, icon: CalendarRange },
    { key: "apptMonth", label: "Próximos 30 dias", value: stats.monthCount, icon: Users },
  ].filter((c) => show[c.key as DashboardBlock]);

  const financeCards = [
    { key: "balance", label: "Saldo em caixa", cents: finance.balanceCents, hint: "ver extrato", href: "/admin/financeiro" },
    { key: "todayIn", label: "Entrou hoje", cents: finance.todayInCents, hint: `no mês: ${formatBRL(finance.monthInCents)}`, href: "/admin/relatorios" },
    {
      key: "receivable",
      label: "A receber",
      cents: finance.receivableCents,
      hint: `${finance.receivableCount} pendência(s)`,
      href: "/admin/contas-a-receber",
    },
    {
      key: "payableDue",
      label: `Contas a vencer (${payableDueDays} dias)`,
      cents: finance.payableDueCents,
      hint: finance.overduePayables ? `${finance.overduePayables} atrasada(s)` : `${finance.payableDueCount} conta(s)`,
      href: "/admin/contas-a-pagar",
      alert: finance.overduePayables > 0,
    },
  ].filter((c) => show[c.key as DashboardBlock]);
  const showLists = show.todayList || show.upcomingList;
  const showAlerts = show.reminders || show.returns || show.birthdays || show.lapsed || show.lowStock;

  function openAppointment(id: string) {
    setSelectedId(id);
    setOpen(true);
  }

  const today = todayDateStr();
  const hour = Number(nowTimeStr().slice(0, 2));
  const greeting = hour >= 5 && hour < 12 ? "Bom dia" : hour >= 12 && hour < 18 ? "Boa tarde" : "Boa noite";
  const GreetingIcon = hour >= 5 && hour < 12 ? Sunrise : hour >= 12 && hour < 18 ? Sun : MoonStar;

  const sections: Record<DashboardSection, ReactNode> = {
    quickActions: show.quickActions ? <TaskShortcuts cashOpen={cashOpen} /> : null,

    goal: show.goal ? <GoalCard goal={goal} monthInCents={finance.monthInCents} /> : null,

    finance: financeCards.length ? (
      // Celular: carrossel com encaixe (o próximo cartão aparece na borda); tela maior: grade.
      <div
        data-cascata
        className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 xl:grid-cols-4 [&::-webkit-scrollbar]:hidden"
      >
        {financeCards.map((c, i) => (
          <Link
            key={c.label}
            href={c.href}
            className={cn(
              "cartao-vivo group relative min-w-[74%] snap-start overflow-hidden rounded-[22px] border p-5 shadow-softer sm:min-w-0",
              i === 0
                ? "border-transparent bg-gradient-to-br from-brand-pine to-brand-pineSoft text-brand-onPine"
                : "border-brand-beige bg-white"
            )}
          >
            {i === 0 ? (
              <BotanicalBranch className="pointer-events-none absolute -right-4 -top-3 h-28 w-24 rotate-12 text-brand-onPine/10" />
            ) : null}
            <p className={cn("relative flex items-center gap-1.5 text-xs font-medium", i === 0 ? "text-brand-onPine/70" : "text-brand-graphite/70")}>
              {c.alert ? <AlertCircle size={13} className="text-red-700" /> : null}
              {c.label}
            </p>
            <p
              className={cn(
                "valor-sensivel relative mt-2 truncate text-2xl font-semibold tabular-nums tracking-tight",
                i === 0 ? "text-brand-onPine" : "text-brand-graphite"
              )}
            >
              <CountUp value={c.cents} format={(n) => formatBRL(Math.round(n))} />
            </p>
            <p
              className={cn(
                "relative mt-1 flex items-center gap-1 text-xs",
                c.hint.includes("R$") && "valor-sensivel",
                c.alert ? "font-medium text-red-700" : i === 0 ? "text-brand-onPine/75" : "text-brand-graphite/70"
              )}
            >
              {c.hint}
              <ArrowUpRight size={12} className="opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden="true" />
            </p>
          </Link>
        ))}
      </div>
    ) : null,

    agenda: statCards.length || show.nowNext ? (
      <div className="space-y-3 sm:space-y-4">
        {show.nowNext ? <NowNextCard appointments={stats.todayAppointments} onOpen={openAppointment} /> : null}
        {statCards.length ? (
          <div data-cascata className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-5">
            {statCards.map(({ label, value, icon: Icon }) => (
              <Card key={label} className="cartao-vivo p-4 sm:p-5">
                <span className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-brand-sage/20 text-brand-moss">
                  <Icon size={18} strokeWidth={1.75} />
                </span>
                <p className="truncate text-2xl font-semibold tabular-nums text-brand-forest">
                  <CountUp value={value} duration={0.8} />
                </p>
                <p className="text-xs text-brand-graphite/70">{label}</p>
              </Card>
            ))}
          </div>
        ) : null}
      </div>
    ) : null,

    alerts: showAlerts ? (
      <div data-cascata className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {show.reminders ? <RemindersCard items={reminders} direct={directWhatsApp} /> : null}
        {show.returns ? <ReturnsCard returns={returns} template={templates?.returnDue ?? ""} /> : null}
        {show.birthdays ? <BirthdaysCard birthdays={birthdays} template={templates?.birthday ?? ""} today={today} /> : null}
        {show.lapsed ? <LapsedCard lapsed={lapsed} lapsedDays={lapsedDays} template={templates?.comeback ?? ""} /> : null}
        {show.lowStock ? <LowStockCard products={lowStock} /> : null}
      </div>
    ) : null,

    calendar: show.calendar ? (
      <div>
        <h2 className="mb-4 font-serif text-xl text-brand-forest">Calendário</h2>
        <CalendarView grid={grid} />
      </div>
    ) : null,

    lists: showLists ? (
      <div className={show.todayList && show.upcomingList ? "grid grid-cols-1 gap-6 lg:grid-cols-2" : "grid grid-cols-1 gap-6"}>
        {show.todayList ? (
          <Card className="p-5">
            <h2 className="mb-4 font-serif text-xl text-brand-forest">Agendamentos de hoje</h2>
            {stats.todayAppointments.length === 0 ? (
              <EmptyState compact title="Agenda livre hoje" hint="Bom momento para cuidar do estoque ou das contas." />
            ) : (
              <ul data-cascata className="space-y-2">
                {stats.todayAppointments.map((a) => (
                  <AppointmentRow key={a.id} appointment={a} onClick={() => openAppointment(a.id)} />
                ))}
              </ul>
            )}
          </Card>
        ) : null}

        {show.upcomingList ? (
          <Card className="p-5">
            <h2 className="mb-4 font-serif text-xl text-brand-forest">Próximos agendamentos</h2>
            {stats.upcoming.length === 0 ? (
              <EmptyState compact title="Nada marcado por enquanto" hint="Os próximos agendamentos aparecem aqui." />
            ) : (
              <ul data-cascata className="space-y-2">
                {stats.upcoming.map((a) => (
                  <AppointmentRow key={a.id} appointment={a} showDate onClick={() => openAppointment(a.id)} />
                ))}
              </ul>
            )}
          </Card>
        ) : null}
      </div>
    ) : null,
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow mb-2 inline-flex items-center gap-1.5">
            <GreetingIcon size={13} className="shrink-0" aria-hidden="true" />
            {formatLongDatePtBR(today)}
          </p>
          <h1 className="font-serif text-[1.9rem] leading-tight tracking-[-0.01em] text-brand-forest sm:text-4xl">
            {greeting}
            <span className="text-brand-moss">.</span>
          </h1>
          <p className="mt-1 text-sm text-brand-graphite/70">
            {stats.todayCount === 0
              ? "Nenhum atendimento marcado para hoje."
              : `${stats.todayCount} atendimento(s) hoje${stats.pendingCount ? ` · ${stats.pendingCount} aguardando confirmação` : ""}.`}
          </p>
        </div>
        {isAdmin ? (
          <Link
            href="/admin/configuracoes?aba=painel"
            className="alvo-cheio inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-brand-moss transition hover:bg-brand-sage/15"
          >
            <Settings2 size={15} aria-hidden="true" /> Escolher o que aparece aqui
          </Link>
        ) : null}
      </div>

      {cashReminder ? <CashReminderBanner reminder={cashReminder} /> : null}

      {unfinished.length ? (
        <UnfinishedBanner
          list={unfinished}
          onOpen={(id) => {
            setSelectedId(id);
            setOpen(true);
          }}
        />
      ) : null}

      {order.map((key) => (sections[key] ? <div key={key}>{sections[key]}</div> : null))}

      <AppointmentDetailModal
        appointmentId={selectedId}
        open={open}
        onClose={() => setOpen(false)}
        onMutated={() => router.refresh()}
      />
    </div>
  );
}

function AlertCard({
  icon: Icon,
  title,
  count,
  children,
  footer,
  guia,
}: {
  /** Alvo do "Me leve lá" (GuideSpotlight). */
  guia?: string;
  icon: typeof CakeSlice;
  title: string;
  count?: number;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Card className="flex flex-col p-5" data-guia={guia}>
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-sage/20 text-brand-moss">
          <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <h2 className="min-w-0 flex-1 font-serif text-lg leading-tight text-brand-forest">{title}</h2>
        {count ? (
          <span className="rounded-full bg-brand-forest px-2 py-0.5 text-xs font-semibold tabular-nums text-brand-ink">{count}</span>
        ) : null}
      </div>
      <div className="flex-1">{children}</div>
      {footer ? <div className="mt-3 border-t border-brand-beige pt-3">{footer}</div> : null}
    </Card>
  );
}

/** Botão de WhatsApp com alvo de toque de 44px; sem modelo, abre a conversa vazia. */
function WhatsAppButton({
  customer,
  template,
  label,
  extra,
}: {
  customer: Customer;
  template: string;
  label: string;
  extra?: Record<string, string>;
}) {
  const message = template ? buildCustomerMessage(template, customer, extra) : "";
  return (
    <a
      href={buildWhatsAppLink(customer.phone, message)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label}: ${customer.fullName}`}
      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-brand-beige px-3 text-xs font-medium text-brand-moss transition hover:border-brand-sage hover:bg-brand-sage/10 active:scale-[0.97]"
    >
      <MessageCircle size={15} aria-hidden="true" />
      <span className="hidden min-[400px]:inline">{label}</span>
    </a>
  );
}

function RemindersCard({ items, direct }: { items: ReminderQueueItem[]; direct: boolean }) {
  const router = useRouter();
  // O que foi aberto/enviado agora continua na lista até a página recarregar.
  const [opened, setOpened] = useState<Record<string, { item: ReminderQueueItem; sentDirect: boolean }>>({});
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const keyOf = (item: ReminderQueueItem) => `${item.appointment.id}:${item.rule.id}`;
  const shown = [
    ...items,
    ...Object.values(opened)
      .map((o) => o.item)
      .filter((o) => !items.some((i) => keyOf(i) === keyOf(o))),
  ].sort((x, y) => `${x.appointment.date} ${x.appointment.startTime}`.localeCompare(`${y.appointment.date} ${y.appointment.startTime}`));
  const pending = shown.filter((i) => !opened[keyOf(i)]).length;

  // A saudação sai da hora do clique: a página pode ter ficado aberta desde a manhã.
  const linkFor = (item: ReminderQueueItem) => {
    const a = item.appointment;
    return buildWhatsAppLink(a.customer.phone, buildReminderMessage(item.rule.template, a, a.customer, a.service, nowTimeStr()));
  };

  const without = (key: string) => (prev: Record<string, string>) => {
    const next = { ...prev };
    delete next[key];
    return next;
  };

  async function mark(item: ReminderQueueItem, sent: boolean) {
    setOpened((prev) => {
      const next = { ...prev };
      if (sent) next[keyOf(item)] = { item, sentDirect: false };
      else delete next[keyOf(item)];
      return next;
    });
    setErrors(without(keyOf(item)));
    await markReminderSentAction(item.appointment.id, item.rule.id, sent);
    router.refresh();
  }

  async function send(item: ReminderQueueItem) {
    const key = keyOf(item);
    setSending((prev) => ({ ...prev, [key]: true }));
    setErrors(without(key));
    try {
      const result = await sendReminderAction(item.appointment.id, item.rule.id);
      if (result.ok) setOpened((prev) => ({ ...prev, [key]: { item, sentDirect: true } }));
      else setErrors((prev) => ({ ...prev, [key]: result.error }));
    } catch {
      setErrors((prev) => ({ ...prev, [key]: "Não foi possível enviar agora." }));
    } finally {
      setSending((prev) => ({ ...prev, [key]: false }));
      router.refresh();
    }
  }

  function openLink(e: React.MouseEvent<HTMLAnchorElement>, item: ReminderQueueItem) {
    e.currentTarget.href = linkFor(item);
    void mark(item, true);
  }

  const buttonClass =
    "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-brand-beige px-3 text-xs font-medium text-brand-moss transition hover:border-brand-sage hover:bg-brand-sage/10 active:scale-[0.97] disabled:opacity-60";

  return (
    <AlertCard
      guia="lembretes"
      icon={BellRing}
      title="Mensagens para enviar"
      count={pending}
      footer={
        <p className="text-xs text-brand-graphite/70">
          {direct
            ? "Enviar manda direto pelo WhatsApp do salão. "
            : "Abrir o WhatsApp marca como aberto. Confira se a mensagem foi enviada. "}
          <Link href="/admin/configuracoes?aba=site" className="alvo-toque font-medium text-brand-moss underline-offset-2 hover:underline">
            Quando cada uma aparece
          </Link>
        </p>
      }
    >
      {shown.length === 0 ? (
        <EmptyState compact title="Nenhuma mensagem agora" hint="Confirmações e lembretes aparecem aqui na hora de mandar." />
      ) : (
        <ul className="space-y-2">
          {shown.map((item) => {
            const a = item.appointment;
            const key = keyOf(item);
            const done = opened[key];
            const error = errors[key];
            return (
              <li key={key} className={cn("rounded-xl border border-brand-beige bg-white px-3 py-2", done && "opacity-70")}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-brand-graphite">{a.customer.fullName}</p>
                    <p className="truncate text-xs text-brand-graphite/70">
                      <span className="font-medium text-brand-moss">{shortTimingLabel(item.rule.timing)}</span> ·{" "}
                      {formatChipDatePtBR(a.date)} {a.startTime} · {serviceWithSession(a)}
                    </p>
                  </div>
                  {done?.sentDirect ? (
                    <span className="inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3 text-xs font-medium text-brand-moss">
                      <CheckCheck size={15} aria-hidden="true" />
                      <span className="hidden min-[400px]:inline">Enviada</span>
                    </span>
                  ) : done ? (
                    <button
                      type="button"
                      onClick={() => mark(item, false)}
                      title="Desmarcar"
                      aria-label={`Mensagem aberta para ${a.customer.fullName}. Desmarcar`}
                      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-brand-moss transition hover:bg-brand-sage/10"
                    >
                      <Check size={15} aria-hidden="true" />
                      <span className="hidden min-[400px]:inline">Aberto</span>
                    </button>
                  ) : direct ? (
                    <button
                      type="button"
                      onClick={() => send(item)}
                      disabled={sending[key]}
                      aria-label={`Enviar mensagem para ${a.customer.fullName}`}
                      className={buttonClass}
                    >
                      {sending[key] ? (
                        <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Send size={15} aria-hidden="true" />
                      )}
                      <span className="hidden min-[400px]:inline">{sending[key] ? "Enviando" : "Enviar"}</span>
                    </button>
                  ) : (
                    <a
                      href={linkFor(item)}
                      onClick={(e) => openLink(e, item)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Enviar mensagem para ${a.customer.fullName}`}
                      className={buttonClass}
                    >
                      <MessageCircle size={15} aria-hidden="true" />
                      <span className="hidden min-[400px]:inline">Enviar</span>
                    </a>
                  )}
                </div>
                {error && !done ? (
                  <p role="alert" className="mt-1.5 text-xs text-red-700">
                    {error}{" "}
                    <a
                      href={linkFor(item)}
                      onClick={(e) => openLink(e, item)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium underline underline-offset-2"
                    >
                      Abrir no WhatsApp
                    </a>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </AlertCard>
  );
}

function BirthdaysCard({ birthdays, template, today }: { birthdays: UpcomingBirthday[]; template: string; today: string }) {
  return (
    <AlertCard icon={CakeSlice} title="Aniversariantes da semana" count={birthdays.length}>
      {birthdays.length === 0 ? (
        <EmptyState compact title="Ninguém faz aniversário nesta semana" hint="Cadastre a data na ficha do cliente, em Clientes." />
      ) : (
        <ul className="space-y-2">
          {birthdays.map(({ customer, date, daysAway }) => (
            <li key={customer.id} className="flex items-center justify-between gap-3 rounded-xl border border-brand-beige bg-white px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-brand-graphite">{customer.fullName}</p>
                <p className={cn("text-xs", daysAway === 0 ? "font-semibold text-brand-forest" : "text-brand-graphite/70")}>
                  {date === today ? "Hoje" : daysAway === 1 ? "Amanhã" : formatChipDatePtBR(date)}
                </p>
              </div>
              <WhatsAppButton customer={customer} template={template} label="Dar parabéns" />
            </li>
          ))}
        </ul>
      )}
    </AlertCard>
  );
}

function LapsedCard({
  lapsed,
  lapsedDays,
  template,
}: {
  lapsed: { total: number; list: LapsedCustomer[] };
  lapsedDays: number;
  template: string;
}) {
  return (
    <AlertCard
      icon={UserRoundSearch}
      title={`Não voltam há ${lapsedDays}+ dias`}
      count={lapsed.total}
      footer={
        lapsed.total > lapsed.list.length ? (
          <p className="text-xs text-brand-graphite/70">
            Mostrando {lapsed.list.length} de {lapsed.total}, os que vieram por último primeiro.
          </p>
        ) : null
      }
    >
      {lapsed.list.length === 0 ? (
        <EmptyState compact title="Todo mundo voltando em dia" hint="Quem passar do prazo sem nada marcado aparece aqui." />
      ) : (
        <ul className="space-y-2">
          {lapsed.list.map(({ customer, daysSince }) => (
            <li key={customer.id} className="flex items-center justify-between gap-3 rounded-xl border border-brand-beige bg-white px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-brand-graphite">{customer.fullName}</p>
                <p className="text-xs text-brand-graphite/70">Última visita há {daysSince} dias</p>
              </div>
              <WhatsAppButton customer={customer} template={template} label="Convidar" />
            </li>
          ))}
        </ul>
      )}
    </AlertCard>
  );
}

function ReturnsCard({ returns, template }: { returns: { total: number; list: ReturnDueCustomer[] }; template: string }) {
  return (
    <AlertCard
      icon={Undo2}
      title="Retornos para chamar"
      count={returns.total}
      footer={
        returns.total > returns.list.length ? (
          <p className="text-xs text-brand-graphite/70">
            Mostrando {returns.list.length} de {returns.total}, os mais atrasados primeiro.
          </p>
        ) : null
      }
    >
      {returns.list.length === 0 ? (
        <EmptyState compact title="Nenhum retorno nesta semana" hint="Defina o prazo de retorno de cada serviço em Configurações > Serviços." />
      ) : (
        <ul className="space-y-2">
          {returns.list.map(({ customer, serviceName, daysUntil }) => (
            <li key={customer.id} className="flex items-center justify-between gap-3 rounded-xl border border-brand-beige bg-white px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-brand-graphite">{customer.fullName}</p>
                <p className={cn("truncate text-xs", daysUntil < 0 ? "font-medium text-amber-800" : "text-brand-graphite/70")}>
                  {serviceName} ·{" "}
                  {daysUntil === 0 ? "hoje" : daysUntil > 0 ? `em ${daysUntil} dia(s)` : `passou há ${-daysUntil} dia(s)`}
                </p>
              </div>
              <WhatsAppButton customer={customer} template={template} extra={{ servico: serviceName }} label="Chamar" />
            </li>
          ))}
        </ul>
      )}
    </AlertCard>
  );
}

function GoalCard({ goal, monthInCents }: { goal: { goalCents: number; scheduledCents: number }; monthInCents: number }) {
  if (goal.goalCents <= 0) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-sage/20 text-brand-moss">
            <Target size={18} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <p className="text-sm text-brand-graphite/70">Defina uma meta de entradas para acompanhar o mês aqui.</p>
        </div>
        <Link
          href="/admin/configuracoes?aba=painel"
          className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand-moss hover:underline"
        >
          Definir meta <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </Card>
    );
  }
  const forecast = monthInCents + goal.scheduledCents;
  const pct = (v: number) => Math.min(100, Math.round((v / goal.goalCents) * 100));
  const reached = monthInCents >= goal.goalCents;
  return (
    <Card className="p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 font-serif text-lg text-brand-forest">
          <Target size={18} strokeWidth={1.75} className="text-brand-moss" aria-hidden="true" /> Meta do mês
        </h2>
        <p className="valor-sensivel text-sm tabular-nums text-brand-graphite/70">
          <strong className="text-brand-graphite">{formatBRL(monthInCents)}</strong> de {formatBRL(goal.goalCents)} (
          {pct(monthInCents)}%)
        </p>
      </div>
      <div
        className="relative h-3 overflow-hidden rounded-full bg-brand-beige"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct(monthInCents)}
        aria-label="Entradas do mês em relação à meta"
      >
        {/* Faixa clara = previsão com o que está marcado; faixa cheia = o que já entrou. */}
        <div className="absolute inset-y-0 left-0 rounded-full bg-brand-sage/50" style={{ width: `${pct(forecast)}%` }} />
        <div className="absolute inset-y-0 left-0 rounded-full bg-brand-forest transition-[width] duration-700" style={{ width: `${pct(monthInCents)}%` }} />
      </div>
      <p className="valor-sensivel mt-2 text-xs text-brand-graphite/70">
        {reached
          ? "Meta alcançada neste mês."
          : `Com o que está marcado até o fim do mês, a previsão é ${formatBRL(forecast)} (${pct(forecast)}%). Faltam ${formatBRL(goal.goalCents - monthInCents)}.`}
      </p>
    </Card>
  );
}

function LowStockCard({ products }: { products: Product[] }) {
  return (
    <AlertCard
      icon={Package}
      title="Estoque baixo"
      count={products.length}
      footer={
        <Link href="/admin/estoque" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand-moss hover:underline">
          Ir para o estoque <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      }
    >
      {products.length === 0 ? (
        <EmptyState compact title="Estoque em dia" hint="Defina o mínimo de cada produto em Estoque para receber o aviso." />
      ) : (
        <ul className="space-y-2">
          {products.slice(0, 8).map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-brand-beige bg-white px-3 py-2.5">
              <p className="min-w-0 truncate text-sm font-medium text-brand-graphite">{p.name}</p>
              <p
                className={cn(
                  "shrink-0 text-xs font-semibold tabular-nums",
                  p.stockQuantity === 0 ? "text-red-700" : "text-amber-800"
                )}
              >
                {p.stockQuantity === 0 ? "Acabou" : `${p.stockQuantity} de ${p.minStock}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </AlertCard>
  );
}

function AppointmentRow({
  appointment,
  onClick,
  showDate,
}: {
  appointment: AppointmentWithRelations;
  onClick: () => void;
  showDate?: boolean;
}) {
  return (
    <li>
      <button
        onClick={onClick}
        className="group flex w-full items-center justify-between gap-3 rounded-xl border border-brand-beige bg-white px-4 py-3 text-left text-sm transition duration-300 hover:translate-x-1 hover:border-brand-sage hover:shadow-softer active:scale-[0.99]"
      >
        <div className="min-w-0">
          <p className="truncate font-medium text-brand-graphite">{appointment.customer.fullName}</p>
          <p className="truncate text-xs text-brand-graphite/70">
            {serviceWithSession(appointment)} · {showDate ? `${formatShortDatePtBR(appointment.date)} · ` : ""}
            {appointment.startTime}
          </p>
        </div>
        <StatusBadge status={appointment.status} />
      </button>
    </li>
  );
}

function UnfinishedBanner({ list, onOpen }: { list: AppointmentWithRelations[]; onOpen: (id: string) => void }) {
  const today = todayDateStr();
  return (
    <section
      id="nao-concluidos"
      role="alert"
      className="scroll-mt-24 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
    >
      <p className="flex items-center gap-2 font-medium">
        <ClipboardCheck size={20} className="shrink-0" aria-hidden="true" />
        {list.length === 1 ? "1 atendimento já passou e não foi concluído" : `${list.length} atendimentos já passaram e não foram concluídos`}
      </p>
      <p className="mt-1 opacity-80">
        Abra cada um e escolha: finalizar e receber, concluir sem venda, usar o pacote ou marcar a falta. Enquanto isso, ele não entra no
        caixa nem nos relatórios.
      </p>
      <ul className="mt-3 space-y-1.5" data-cascata>
        {list.slice(0, 8).map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => onOpen(a.id)}
              className="flex w-full items-center gap-3 rounded-xl border border-amber-200 bg-white/70 px-3 py-2 text-left text-amber-950 transition hover:bg-white"
            >
              <span className="w-24 shrink-0 tabular-nums">
                {a.date === today ? "Hoje" : formatShortDatePtBR(a.date)} · {a.startTime}
              </span>
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">{a.customer.fullName}</span>
                <span className="opacity-75"> · {serviceWithSession(a)}</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 font-medium">
                Concluir <ArrowUpRight size={15} aria-hidden="true" />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {list.length > 8 ? (
        <Link href="/admin/agendamentos?status=CONFIRMED" className="mt-2 inline-block font-medium underline">
          Ver os outros {list.length - 8}
        </Link>
      ) : null}
    </section>
  );
}

function CashReminderBanner({ reminder }: { reminder: CashReminder }) {
  const urgent = reminder.tone === "alerta";
  return (
    <Link
      href="/admin/caixa"
      role={urgent ? "alert" : "status"}
      className={cn(
        "flex items-center gap-3 rounded-2xl border p-4 text-sm transition",
        urgent
          ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
          : "border-brand-beige bg-brand-cream/70 text-brand-graphite hover:bg-brand-cream"
      )}
    >
      <Banknote size={20} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{reminder.title}</span>
        <span className="block opacity-80">{reminder.detail}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 font-medium">
        Fechar o caixa <ArrowUpRight size={15} aria-hidden="true" />
      </span>
    </Link>
  );
}
