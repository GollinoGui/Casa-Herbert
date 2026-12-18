"use client";

import { reportFailure } from "@/lib/panel/problems";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Ban, History, Minus, Plus, ReceiptText, Search, Trash2, UserPlus } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea, FieldLabel, FieldError, NameInput, PhoneInput, EmailInput } from "@/components/ui/Field";
import { SearchSelect } from "@/components/ui/SearchSelect";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { CustomerTabModal, OpenSalesNotice } from "@/components/admin/CustomerTab";
import { ProductSearch } from "@/components/admin/SaleModal";
import { adminAppointmentFormSchema } from "@/lib/booking/validators";
import {
  adminCreateAppointmentAction,
  adminFreeTimesAction,
  listProfessionalsAction,
} from "@/lib/actions/admin/appointments";
import { listOpenSalesAction } from "@/lib/actions/admin/sales";
import { listActiveProductsAction, listProductReservationsAction } from "@/lib/actions/admin/products";
import { reservedByProduct } from "@/lib/reservations/reservation";
import { formatBRL } from "@/lib/utils/money";
import { useIsAdmin } from "@/components/admin/PanelUserProvider";
import { listActiveServicesAction } from "@/lib/actions/admin/services";
import { listCustomersAction } from "@/lib/actions/admin/customers";
import { canonicalPhone, formatPhoneDisplay } from "@/lib/utils/phone";
import { searchCustomers } from "@/lib/utils/customer-search";
import { formatLongDatePtBR, nowTimeStr, todayDateStr } from "@/lib/utils/date-format";
import { AppointmentDetailModal } from "@/components/admin/AppointmentDetailModal";
import { diagnoseFailure, resolveProblem, type Problem } from "@/lib/panel/problems";
import type { Customer, Product, Professional, Sale, Service } from "@/types";

type FormValues = z.infer<typeof adminAppointmentFormSchema>;

const EMPTY_VALUES = (date: string, startTime: string, customerId = ""): FormValues => ({
  customerMode: "existing",
  customerId,
  newCustomerName: "",
  newCustomerPhone: "",
  newCustomerEmail: "",
  serviceId: "",
  date,
  startTime,
  priceCents: null,
  adminNotes: "",
  status: "CONFIRMED",
});

interface NewAppointmentModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  initialDate?: string;
  initialStartTime?: string;
  /** Já abre com este cliente selecionado (ex.: botão "Agendar" na ficha do cliente). */
  initialCustomerId?: string;
  /** Mostra "Bloquear este horário" (almoço, ausência) e troca para o bloqueio com a data e a hora do formulário. */
  onBlockInstead?: (date: string, startTime: string) => void;
}

export function NewAppointmentModal({
  open,
  onClose,
  onCreated,
  initialDate,
  initialStartTime,
  initialCustomerId,
  onBlockInstead,
}: NewAppointmentModalProps) {
  // Secretária marca com o preço do serviço; valor, desconto e produtos ficam com o administrador.
  const isAdmin = useIsAdmin();
  const [services, setServices] = useState<Service[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerQuery, setCustomerQuery] = useState("");
  /** Cliente nova é parente da titular do celular digitado: ficha própria no mesmo número. */
  const [sharePhone, setSharePhone] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [loadingLists, setLoadingLists] = useState(false);
  /** Listas que não vieram do servidor e o porquê. */
  const [loadProblem, setLoadProblem] = useState<{ problem: Problem; lists: string[] } | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [professionalId, setProfessionalId] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  // Já separado para outros agendamentos.
  const [reserved, setReserved] = useState<Record<string, number>>({});
  const [productLines, setProductLines] = useState<{ product: Product; quantity: number }[]>([]);
  const [addingProduct, setAddingProduct] = useState(false);
  const [discountCents, setDiscountCents] = useState(0);
  /** Contas em aberto do cliente escolhido (só administrador). */
  const [openSales, setOpenSales] = useState<Sale[]>([]);
  const [tabOpen, setTabOpen] = useState(false);
  const [tabVersion, setTabVersion] = useState(0);
  /** Atendimento passado recém-criado: abre o detalhe para concluir (receber ou sem venda). */
  const [finishingId, setFinishingId] = useState<string | null>(null);
  /** Dados prontos para gravar, esperando o "sim" do aviso de atendimento antigo. */
  const [confirmPast, setConfirmPast] = useState<FormValues | null>(null);
  const [savingPast, setSavingPast] = useState(false);
  /** Horários em que o serviço escolhido cabe na data escolhida (null = ainda carregando / sem serviço e data). */
  const [freeTimes, setFreeTimes] = useState<string[] | null>(null);
  const [dayWindows, setDayWindows] = useState<{ startTime: string; endTime: string }[]>([]);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(adminAppointmentFormSchema),
    defaultValues: EMPTY_VALUES(initialDate ?? "", initialStartTime ?? ""),
  });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadProblem(null);
    setLoadingLists(true);
    // Cada lista carrega sozinha: uma falha não pode deixar o formulário inteiro vazio e mudo.
    const failedLists: string[] = [];
    function load<T>(what: string, call: () => Promise<T>, apply: (value: T) => void) {
      return call()
        .then((value) => {
          // Sessão vencida: o middleware redireciona a chamada e ela volta vazia, sem erro.
          if (value === undefined) throw new Error(`${what}: resposta vazia do servidor`);
          if (!cancelled) apply(value);
        })
        .catch((err) => {
          console.error(`Novo agendamento: falha ao carregar ${what}`, err);
          failedLists.push(what);
        });
    }
    Promise.all([
      load("clientes", listCustomersAction, setCustomers),
      load("serviços", listActiveServicesAction, setServices),
      load("profissionais", listProfessionalsAction, (pros) => {
        setProfessionals(pros);
        // Hoje só o Herbert atende: já vem selecionado.
        setProfessionalId(pros[0]?.id ?? "");
      }),
      isAdmin ? load("produtos", listActiveProductsAction, setProducts) : setProducts([]),
      isAdmin ? listProductReservationsAction().then((list) => setReserved(reservedByProduct(list)), () => setReserved({})) : setReserved({}),
    ]).then(async () => {
      const problem = failedLists.length ? await diagnoseFailure() : null;
      if (cancelled) return;
      if (problem) setLoadProblem({ problem, lists: failedLists });
      setLoadingLists(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, isAdmin, loadAttempt]);

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setProductLines([]);
    setAddingProduct(false);
    setDiscountCents(0);
    setCustomerQuery("");
    reset(EMPTY_VALUES(initialDate ?? "", initialStartTime ?? "", initialCustomerId));
  }, [open, initialDate, initialStartTime, initialCustomerId, reset]);

  const customerMode = watch("customerMode");
  const priceCents = watch("priceCents") ?? null;
  const productsTotal = productLines.reduce((sum, l) => sum + l.product.priceCents * l.quantity, 0);
  const estimatedTotal = Math.max(0, (priceCents ?? 0) + productsTotal - discountCents);

  function addProductLine(product: Product) {
    setAddingProduct(false);
    setProductLines((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        const free = product.stockQuantity - (reserved[product.id] ?? 0);
        return prev.map((l) => (l === existing ? { ...l, quantity: Math.min(l.quantity + 1, Math.max(free, l.quantity)) } : l));
      }
      return [...prev, { product, quantity: 1 }];
    });
  }
  const customerId = watch("customerId");
  const serviceId = watch("serviceId");
  const date = watch("date");
  const startTime = watch("startTime");
  const today = todayDateStr();
  const pastVisit = isAdmin && !!date && !!startTime && (date < today || (date === today && startTime <= nowTimeStr()));
  // Dia fechado (ex.: sábado) não tem horário livre, mas o admin ainda registra o que já foi feito.
  const canRecordPast = isAdmin && !!date && date <= today;
  const newCustomerPhone = watch("newCustomerPhone") ?? "";
  const selectedService = services.find((s) => s.id === serviceId) ?? null;

  useEffect(() => {
    if (!open || !serviceId || !date || pastVisit) {
      setFreeTimes(null);
      return;
    }
    let cancelled = false;
    setFreeTimes(null);
    adminFreeTimesAction(serviceId, date).then(
      (result) => {
        if (cancelled) return;
        setFreeTimes(result.times);
        setDayWindows(result.windows);
      },
      () => !cancelled && setFreeTimes(null)
    );
    return () => {
      cancelled = true;
    };
  }, [open, serviceId, date, pastVisit]);

  const timeOutsideFree = !!startTime && freeTimes != null && !freeTimes.includes(startTime);
  const outsideHours =
    timeOutsideFree && dayWindows.length > 0 && !dayWindows.some((w) => startTime >= w.startTime && startTime < w.endTime);
  const hoursText = dayWindows.map((w) => `${w.startTime} às ${w.endTime}`).join(" e ");

  const selectedCustomer = customers.find((c) => c.id === customerId) ?? null;
  useEffect(() => {
    setOpenSales([]);
    if (!open) setTabOpen(false);
    if (!open || !isAdmin || !customerId) return;
    let alive = true;
    listOpenSalesAction(customerId).then(
      (list) => alive && setOpenSales(list ?? []),
      (err) => console.error("Novo agendamento: falha ao carregar contas em aberto", err)
    );
    return () => {
      alive = false;
    };
  }, [open, isAdmin, customerId, tabVersion]);
  const customerMatches = useMemo(
    () => searchCustomers(customers, customerQuery, 8),
    [customers, customerQuery]
  );
  // Sem "é parente", o servidor liga à titular do número (findOrCreateCustomer);
  // o aviso evita a surpresa de o nome digitado aqui não ser usado.
  const existingForNewPhone = useMemo(() => {
    const phone = canonicalPhone(newCustomerPhone);
    return phone.length >= 10 ? customers.find((c) => c.normalizedPhone === phone && !c.phoneOwnerId) ?? null : null;
  }, [customers, newCustomerPhone]);
  const newCustomerName = watch("newCustomerName") ?? "";

  useEffect(() => {
    setSharePhone(false);
  }, [existingForNewPhone, open]);

  function pickCustomer(customer: Customer) {
    setValue("customerMode", "existing");
    setValue("customerId", customer.id, { shouldValidate: true });
    setCustomerQuery("");
  }

  const queryIsPhone = /\d/.test(customerQuery) && !/[a-z]/i.test(customerQuery);

  function onCustomerQueryChange(value: string) {
    setCustomerQuery(value);
    // Telefone completo de alguém já cadastrado: escolhe direto, sem precisar clicar.
    const phone = canonicalPhone(value);
    if (/[a-z]/i.test(value) || phone.length < 10) return;
    const same = customers.filter((c) => c.normalizedPhone === phone);
    if (same.length === 1) pickCustomer(same[0]);
  }

  /** Não achou: leva o que foi digitado para o cadastro de cliente novo. */
  function startNewCustomerFromQuery() {
    const typed = customerQuery.trim();
    setValue("customerMode", "new");
    if (queryIsPhone) setValue("newCustomerPhone", typed);
    else setValue("newCustomerName", typed);
    setCustomerQuery("");
  }

  function handleServiceChange(id: string) {
    setValue("serviceId", id, { shouldValidate: true });
    const service = services.find((s) => s.id === id);
    if (service) {
      setValue("priceCents", service.priceCents);
    }
  }

  function onSubmit(values: FormValues) {
    // Sem escolha, o servidor grava na titular do número e o nome digitado se perde.
    if (values.customerMode === "new" && existingForNewPhone && !sharePhone) {
      setSubmitError(
        `Esse celular já é de ${existingForNewPhone.fullName}. Clique em "Usar cadastro de ${existingForNewPhone.fullName}" ou em "É parente" antes de criar.`
      );
      return;
    }
    if (pastVisit) {
      setConfirmPast(values);
      return;
    }
    return save(values);
  }

  async function save(values: FormValues) {
    setSubmitError(null);
    let result: Awaited<ReturnType<typeof adminCreateAppointmentAction>>;
    try {
      result = await adminCreateAppointmentAction({
      serviceId: values.serviceId,
      date: values.date,
      startTime: values.startTime,
      priceCentsOverride: values.priceCents ?? null,
      customerId: values.customerMode === "existing" ? values.customerId : undefined,
      newCustomer:
        values.customerMode === "new"
          ? {
              fullName: values.newCustomerName!,
              phone: values.newCustomerPhone!,
              email: values.newCustomerEmail || null,
              sharePhone: sharePhone && !!existingForNewPhone,
            }
          : undefined,
      adminNotes: values.adminNotes || null,
      status: values.status,
      professionalId: professionalId || null,
      discountCents,
      products: productLines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
      pastVisit,
    });
      // Sessão vencida: a chamada é redirecionada e volta vazia, sem erro.
      if (!result) throw new Error("Resposta vazia do servidor");
    } catch (err) {
      console.error(err);
      const problem = await diagnoseFailure();
      setSubmitError(`O agendamento não foi salvo. ${problem.title}: ${problem.text}`);
      return;
    }

    if (!result.ok) {
      if (result.freeTimes) setFreeTimes(result.freeTimes);
      setSubmitError(
        result.error === "SLOT_NO_LONGER_AVAILABLE"
          ? pastVisit
            ? "Há outro atendimento em aberto nesse horário. Conclua ou cancele aquele antes, ou mude o horário."
            : result.message ?? "Esse horário não está mais disponível. Escolha outro."
          : result.error
      );
      return;
    }
    // Atendimento antigo: abre para concluir. Com produtos separados: abre para imprimir a etiqueta.
    if (pastVisit || productLines.length > 0) setFinishingId(result.appointment.id);
    onCreated();
  }

  return (
    <>
    <Modal open={open} onClose={onClose} title="Novo agendamento" widthClassName="max-w-xl">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {onBlockInstead ? (
          <button
            type="button"
            onClick={() => onBlockInstead(date, startTime)}
            className="flex w-full items-center gap-2 rounded-xl border border-dashed border-brand-beige px-3 py-2 text-left text-sm text-brand-graphite/80 transition hover:border-brand-moss hover:bg-brand-cream/50"
          >
            <Ban size={15} className="shrink-0 text-brand-moss" aria-hidden="true" />
            <span>
              Não é atendimento? <strong>Bloquear este horário</strong> (almoço, ausência, compromisso).
            </span>
          </button>
        ) : null}
        {loadProblem ? (
          <div role="alert" className="rounded-xl border-2 border-red-300 bg-red-50 p-4 text-sm text-red-900">
            <p className="flex items-center gap-2 font-semibold text-red-800">
              <AlertTriangle size={18} aria-hidden="true" />
              {loadProblem.problem.title}
            </p>
            <p className="mt-1">
              Não carregou: <strong>{loadProblem.lists.join(", ")}</strong>. Por isso essas listas estão vazias.
            </p>
            <p className="mt-1 leading-relaxed">{loadProblem.problem.text}</p>
            <button
              type="button"
              onClick={() => {
                const kind = loadProblem.problem.kind;
                if (kind === "updated" || kind === "session") resolveProblem(kind);
                else setLoadAttempt((n) => n + 1);
              }}
              className="mt-3 rounded-xl bg-red-700 px-5 py-2.5 font-semibold text-snow hover:bg-red-800"
            >
              {loadProblem.problem.action}
            </button>
          </div>
        ) : loadingLists ? (
          <p role="status" className="rounded-xl bg-brand-cream/60 px-4 py-3 text-sm text-brand-graphite/80">
            Carregando clientes e serviços...
          </p>
        ) : null}
        <div>
          <FieldLabel>Cliente</FieldLabel>
          <div className="mb-2 flex gap-4 text-sm text-brand-graphite">
            <label className="flex items-center gap-1.5">
              <input type="radio" value="existing" {...register("customerMode")} /> Cliente existente
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" value="new" {...register("customerMode")} /> Novo cliente
            </label>
          </div>
          {customerMode === "existing" ? (
            <div>
              {selectedCustomer ? (
                <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-moss/40 bg-brand-cream/50 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-brand-graphite">{selectedCustomer.fullName}</p>
                    <p className="text-xs text-brand-graphite/70">{formatPhoneDisplay(selectedCustomer.phone)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setValue("customerId", "")}
                    className="shrink-0 text-xs font-medium text-brand-moss hover:underline"
                  >
                    Trocar
                  </button>
                </div>
                <OpenSalesNotice sales={openSales} />
                {isAdmin ? (
                  <Button type="button" variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={() => setTabOpen(true)}>
                    <ReceiptText size={14} aria-hidden="true" /> Ver comanda
                  </Button>
                ) : null}
                </div>
              ) : (
                <div>
                  <div className="relative">
                    <Search
                      size={15}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-graphite/70"
                    />
                    <Input
                      value={customerQuery}
                      onChange={(e) => onCustomerQueryChange(e.target.value)}
                      onKeyDown={(e) => {
                        // Enter escolhe o primeiro da lista em vez de enviar o formulário pela metade.
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        if (customerQuery.trim() && customerMatches[0]) pickCustomer(customerMatches[0]);
                      }}
                      placeholder="Digite o nome ou o telefone"
                      aria-label="Buscar cliente"
                      aria-describedby="customer-search-hint"
                      className="pl-9"
                    />
                  </div>
                  <p id="customer-search-hint" className="mt-1.5 text-xs text-brand-graphite/70">
                    Basta o começo do nome (ex.: &quot;mari&quot;) ou parte do telefone. Depois clique no cliente.
                  </p>
                  <ul className="mt-2 max-h-52 overflow-y-auto overscroll-contain rounded-xl border border-brand-beige">
                    {customerMatches.length === 0 ? (
                      <li className="px-4 py-3 text-sm text-brand-graphite/70">
                        {loadingLists ? (
                          "Carregando clientes..."
                        ) : loadProblem?.lists.includes("clientes") ? (
                          "A lista de clientes não carregou. Veja o aviso em vermelho acima."
                        ) : customers.length === 0 ? (
                          "Ainda não há clientes cadastrados. Marque “Novo cliente” acima."
                        ) : (
                          <>
                            <p>
                              Nenhum cliente com {queryIsPhone ? "esse telefone" : "esse nome"}. Confira se digitou certo ou
                              tente só as primeiras letras.
                            </p>
                            <button
                              type="button"
                              onClick={startNewCustomerFromQuery}
                              className="mt-2 inline-flex items-center gap-1.5 font-medium text-brand-moss hover:underline"
                            >
                              <UserPlus size={15} aria-hidden="true" />
                              Cadastrar “{customerQuery.trim()}” como cliente novo
                            </button>
                          </>
                        )}
                      </li>
                    ) : (
                      customerMatches.map((c) => (
                        <li key={c.id}>
                          <button
                            type="button"
                            onClick={() => pickCustomer(c)}
                            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-brand-cream"
                          >
                            <span className="truncate font-medium text-brand-graphite">{c.fullName}</span>
                            <span className="shrink-0 text-xs text-brand-graphite/70">{formatPhoneDisplay(c.phone)}</span>
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              )}
              <FieldError>{errors.customerId?.message}</FieldError>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <NameInput placeholder="Nome completo" {...register("newCustomerName")} />
                <FieldError>{errors.newCustomerName?.message}</FieldError>
              </div>
              <div>
                <PhoneInput placeholder="WhatsApp com DDD" {...register("newCustomerPhone")} />
                <FieldError>{errors.newCustomerPhone?.message}</FieldError>
                {existingForNewPhone && sharePhone ? (
                  <div className="mt-2 rounded-xl border border-brand-moss/40 bg-brand-cream/40 p-3 text-sm text-brand-graphite">
                    <p>
                      Vai ser criada uma ficha nova{newCustomerName.trim() ? ` para ${newCustomerName.trim()}` : ""}, usando o
                      celular de <strong>{existingForNewPhone.fullName}</strong> (parente).
                    </p>
                    <button
                      type="button"
                      onClick={() => setSharePhone(false)}
                      className="mt-1.5 text-xs font-medium text-brand-moss hover:underline"
                    >
                      Não é parente, desfazer
                    </button>
                  </div>
                ) : existingForNewPhone ? (
                  <div className="mt-2 rounded-xl border border-brand-gold/40 bg-brand-gold/10 p-3 text-sm text-brand-graphite">
                    <p>
                      Esse celular já é de <strong>{existingForNewPhone.fullName}</strong>. Se for a mesma pessoa, o
                      agendamento vai para esse cadastro.
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                      <button
                        type="button"
                        onClick={() => pickCustomer(existingForNewPhone)}
                        className="text-xs font-medium text-brand-moss hover:underline"
                      >
                        Usar cadastro de {existingForNewPhone.fullName}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSharePhone(true)}
                        className="text-xs font-medium text-brand-moss hover:underline"
                      >
                        É parente: cadastrar à parte no mesmo celular
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
              <div>
                <EmailInput placeholder="E-mail (opcional)" {...register("newCustomerEmail")} />
              </div>
            </div>
          )}
        </div>

        <div>
          <FieldLabel htmlFor="serviceId">Serviço</FieldLabel>
          <SearchSelect
            id="serviceId"
            value={serviceId}
            onChange={handleServiceChange}
            placeholder="Clique e digite o começo do serviço"
            emptyText={
              loadingLists
                ? "Carregando serviços..."
                : loadProblem?.lists.includes("serviços")
                  ? "A lista de serviços não carregou. Veja o aviso em vermelho no topo."
                  : services.length === 0
                    ? "Nenhum serviço ativo. Cadastre em Serviços, no menu."
                    : "Nenhum serviço com esse nome. Tente só as primeiras letras."
            }
            options={services.map((s) => ({ value: s.id, label: s.name, hint: `${s.durationMinutes} min` }))}
          />
          <FieldError>{errors.serviceId?.message}</FieldError>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <FieldLabel htmlFor="date">Data</FieldLabel>
            <Input id="date" type="date" {...register("date")} />
            <FieldError>{errors.date?.message}</FieldError>
          </div>
          <div>
            <FieldLabel htmlFor="startTime">Horário</FieldLabel>
            <Input id="startTime" type="time" {...register("startTime")} />
            <FieldError>{errors.startTime?.message}</FieldError>
          </div>
        </div>

        {freeTimes != null ? (
          <div className="rounded-xl bg-brand-cream/50 px-4 py-3 text-sm">
            {freeTimes.length === 0 ? (
              <p className="text-brand-graphite/70">
                Nenhum horário livre nesse dia comporta {selectedService ? `os ${selectedService.durationMinutes} min deste serviço` : "este serviço"}.
                {canRecordPast
                  ? " Se o atendimento já aconteceu, preencha o horário em que foi feito para registrá-lo."
                  : " Tente outra data."}
              </p>
            ) : (
              <>
                <p className={timeOutsideFree ? "text-amber-800" : "text-brand-graphite/70"}>
                  {outsideHours
                    ? `${startTime} está fora do horário de atendimento desse dia (${hoursText}). Para atender nesse horário, ajuste em Configurações > Salão e agenda. Horários livres:`
                    : timeOutsideFree
                      ? `${startTime} não está livre para este serviço. Horários livres nesse dia:`
                      : "Horários livres nesse dia:"}
                </p>
                <div className="mt-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                  {freeTimes.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setValue("startTime", t, { shouldValidate: true });
                        setSubmitError(null);
                      }}
                      aria-pressed={t === startTime}
                      className={
                        t === startTime
                          ? "rounded-lg bg-brand-forest px-2.5 py-1 text-xs font-semibold tabular-nums text-brand-ink"
                          : "rounded-lg border border-brand-beige bg-white px-2.5 py-1 text-xs tabular-nums text-brand-graphite hover:border-brand-moss"
                      }
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-4">
          <div>
            <FieldLabel htmlFor="professionalId">Profissional</FieldLabel>
            <Select id="professionalId" value={professionalId} onChange={(e) => setProfessionalId(e.target.value)}>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          {!pastVisit ? (
            <div>
              <FieldLabel htmlFor="status">Status inicial</FieldLabel>
              <Select id="status" {...register("status")}>
                <option value="CONFIRMED">Confirmado</option>
                <option value="PENDING">Pendente</option>
              </Select>
            </div>
          ) : null}
        </div>

        {pastVisit ? (
          <div className="flex gap-2 rounded-xl border border-brand-gold/40 bg-brand-gold/10 p-3 text-sm text-brand-graphite">
            <History size={16} className="mt-0.5 shrink-0 text-brand-moss" aria-hidden="true" />
            <p>
              Esse horário já passou: vai ser registrado como um atendimento que já aconteceu, sem conferir a agenda. Depois de
              salvar, você conclui ali mesmo (receber, concluir sem venda ou usar sessão de pacote).
            </p>
          </div>
        ) : null}

        {isAdmin ? (
          <>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <FieldLabel htmlFor="priceCents">Valor do serviço</FieldLabel>
              <MoneyInput
                id="priceCents"
                value={priceCents}
                allowEmpty
                placeholder="Sob consulta"
                onChange={(v) => setValue("priceCents", v, { shouldValidate: true })}
              />
              <FieldError>{errors.priceCents?.message}</FieldError>
            </div>
            <div>
              <FieldLabel htmlFor="discountCents">Desconto</FieldLabel>
              <MoneyInput id="discountCents" value={discountCents} onChange={(v) => setDiscountCents(v ?? 0)} />
            </div>
          </div>

          <div>
            <FieldLabel>Separar produtos para o cliente (opcional)</FieldLabel>
            {productLines.length > 0 ? (
              <ul className="mb-2 space-y-1.5">
                {productLines.map((line) => (
                  <li key={line.product.id} className="flex items-center gap-2 rounded-xl border border-brand-beige px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{line.product.name}</span>
                    <div className="flex items-center rounded-full border border-brand-beige">
                      <button
                        type="button"
                        aria-label="Diminuir"
                        className="p-1.5"
                        onClick={() =>
                          setProductLines((prev) => prev.map((l) => (l === line ? { ...l, quantity: Math.max(1, l.quantity - 1) } : l)))
                        }
                      >
                        <Minus size={12} />
                      </button>
                      <span className="w-5 text-center tabular-nums">{line.quantity}</span>
                      <button type="button" aria-label="Aumentar" className="p-1.5" onClick={() => addProductLine(line.product)}>
                        <Plus size={12} />
                      </button>
                    </div>
                    <span className="w-20 text-right tabular-nums">{formatBRL(line.product.priceCents * line.quantity)}</span>
                    <button
                      type="button"
                      aria-label={`Remover ${line.product.name}`}
                      className="p-1 text-brand-graphite/70 hover:text-red-600"
                      onClick={() => setProductLines((prev) => prev.filter((l) => l !== line))}
                    >
                      <Trash2 size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {addingProduct ? (
              <ProductSearch
                products={products}
                stockLeft={(id) =>
                  (products.find((p) => p.id === id)?.stockQuantity ?? 0) -
                  (reserved[id] ?? 0) -
                  (productLines.find((l) => l.product.id === id)?.quantity ?? 0)
                }
                reservedOf={(id) => reserved[id] ?? 0}
                onPick={addProductLine}
                onCancel={() => setAddingProduct(false)}
              />
            ) : (
              <Button type="button" variant="secondary" className="!px-3 !py-2 text-xs" onClick={() => setAddingProduct(true)}>
                <Plus size={14} /> Adicionar produto
              </Button>
            )}
            <p className="mt-1.5 text-xs text-brand-graphite/70">Ficam separados até o atendimento e já entram na venda. O estoque só baixa quando você finalizar.</p>
          </div>

          {priceCents != null || productLines.length > 0 ? (
            <p className="rounded-xl bg-brand-cream/60 px-4 py-3 text-sm text-brand-graphite">
              Total previsto: <strong className="tabular-nums">{formatBRL(estimatedTotal)}</strong>
            </p>
        ) : null}
        </>
        ) : null}

        <div>
          <FieldLabel htmlFor="adminNotes">Observações internas (opcional)</FieldLabel>
          <Textarea id="adminNotes" rows={2} {...register("adminNotes")} />
        </div>

        {Object.keys(errors).length > 0 ? (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            Falta preencher: <strong>{missingFields(errors).join(", ")}</strong>. Os campos estão marcados em vermelho acima.
          </p>
        ) : null}
        {submitError ? (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {submitError}
          </p>
        ) : null}

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Criando..." : pastVisit ? "Registrar atendimento" : "Criar agendamento"}
          </Button>
        </div>
      </form>
    </Modal>
    <Modal open={!!confirmPast} onClose={() => !savingPast && setConfirmPast(null)} title="Cadastrar atendimento antigo?" widthClassName="max-w-md">
      {confirmPast ? (
        <div className="space-y-4">
          <p className="text-sm text-brand-graphite">
            <strong>
              {formatLongDatePtBR(confirmPast.date)} às {confirmPast.startTime}
            </strong>{" "}
            já passou. O atendimento vai entrar como algo que já aconteceu, sem conferir a agenda daquele dia.
          </p>
          <p className="text-sm text-brand-graphite/70">
            Depois de salvar, abre o atendimento para você concluir: receber, concluir sem venda ou usar sessão de pacote.
          </p>
          <p className="text-xs text-brand-graphite/70">Se a data foi digitada errada, volte e corrija.</p>
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="ghost" onClick={() => setConfirmPast(null)} disabled={savingPast}>
              Voltar e corrigir
            </Button>
            <Button
              type="button"
              disabled={savingPast}
              onClick={async () => {
                setSavingPast(true);
                try {
                  await save(confirmPast);
                  setConfirmPast(null);
                } catch (err) {
                  void reportFailure(err);
                } finally {
                  setSavingPast(false);
                }
              }}
            >
              {savingPast ? "Registrando..." : "Sim, cadastrar"}
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
    {isAdmin ? (
      <CustomerTabModal
        customer={selectedCustomer}
        open={open && tabOpen}
        onClose={() => setTabOpen(false)}
        onChanged={() => setTabVersion((n) => n + 1)}
      />
    ) : null}
    {isAdmin ? (
      <AppointmentDetailModal
        appointmentId={finishingId}
        open={!!finishingId}
        onClose={() => setFinishingId(null)}
        onMutated={onCreated}
      />
    ) : null}
    </>
  );
}

const FIELD_NAMES: Partial<Record<keyof FormValues, string>> = {
  customerId: "cliente",
  newCustomerName: "nome do cliente",
  newCustomerPhone: "WhatsApp do cliente",
  serviceId: "serviço",
  date: "data",
  startTime: "horário",
  priceCents: "valor",
  adminNotes: "observações",
};

function missingFields(errors: Partial<Record<keyof FormValues, unknown>>): string[] {
  return (Object.keys(errors) as (keyof FormValues)[]).map((k) => FIELD_NAMES[k] ?? k);
}
