"use client";

import { reportFailure } from "@/lib/panel/problems";
import { SearchSelect } from "@/components/ui/SearchSelect";
import { bestScore, rankBySearch } from "@/lib/utils/search";
import { useEffect, useMemo, useState } from "react";
import { ClipboardList, Loader2, Minus, Package, PackageCheck, Plus, Printer, ScanBarcode, Scissors, Search, Trash2, PenLine } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea, FieldLabel } from "@/components/ui/Field";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { DiscountInput } from "@/components/ui/DiscountInput";
import { amountDiscount, discountCentsOf, formatPercent, NO_DISCOUNT, type Discount } from "@/lib/utils/discount";
import { BarcodeScanner } from "@/components/admin/BarcodeScanner";
import { CustomerPicker } from "@/components/admin/CustomerPicker";
import { ReceiptButton } from "@/components/admin/ReceiptButton";
import { OpenSalesPicker } from "@/components/admin/OpenSalesPicker";
import { openAmount } from "@/lib/finance/charge";
import { listOpenSalesAction, registerSaleAction } from "@/lib/actions/admin/sales";
import { getCustomerCreditBalanceAction } from "@/lib/actions/admin/customer-credits";
import { listActiveProductsAction, listProductReservationsAction, setProductStockAction } from "@/lib/actions/admin/products";
import { draftTotals, makeTabSlip, reservedByProduct } from "@/lib/reservations/reservation";
import { deleteSaleDraftAction, listSaleDraftsAction, saveSaleDraftAction } from "@/lib/actions/admin/sale-drafts";
import { listActiveServicesAction } from "@/lib/actions/admin/services";
import { listCustomersAction } from "@/lib/actions/admin/customers";
import { getAppointmentProductsAction, listProfessionalsAction } from "@/lib/actions/admin/appointments";
import { useFinanceOptions } from "@/components/admin/FinanceOptionsProvider";
import { CardFeeNotice, InstallmentsSelect } from "@/components/admin/CardFeeFields";
import { formatBRL } from "@/lib/utils/money";
import { formatChipDatePtBR, salonDateOf, todayDateStr } from "@/lib/utils/date-format";
import { cn } from "@/lib/utils/cn";
import type { AppointmentWithRelations, Customer, PaymentMethod, Product, ProductReservation, Professional, Sale, SaleDraft, Service } from "@/types";
import type { SaleLineInput } from "@/lib/data/sales";

export interface SaleLine {
  key: string;
  type: "service" | "product" | "custom";
  refId: string | null;
  description: string;
  unitPriceCents: number;
  quantity: number;
}

export interface SalePrefill {
  customerId?: string | null;
  lines?: SaleLine[];
  payment?: { amountCents: number | null; method: PaymentMethod; receiptTxid: string | null; date: string | null };
}

interface SaleModalProps {
  open: boolean;
  onClose: () => void;
  onCompleted: () => void;
  /** Finalizar atendimento (confirmado) ou lançar algo depois dele (concluído). */
  appointment?: AppointmentWithRelations | null;
  /** "pending" = o cliente levou e não pagou: a venda já começa como "fica em aberto". */
  mode?: "sale" | "pending";
  prefill?: SalePrefill | null;
  /** Comanda aberta para mexer, imprimir ou fechar. */
  draft?: SaleDraft | null;
  /** Venda lançada errada: a tela abre com ela e, ao salvar, a antiga é cancelada e a certa registrada (0039). */
  correcting?: Sale | null;
}

type PaymentMode = "full" | "partial" | "open";

let lineSeq = 0;
const newKey = () => `l${++lineSeq}`;

export function SaleModal({ open, onClose, onCompleted, appointment, mode = "sale", prefill, draft, correcting }: SaleModalProps) {
  const fin = useFinanceOptions();
  const [products, setProducts] = useState<Product[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [professionalId, setProfessionalId] = useState("");
  const [lines, setLines] = useState<SaleLine[]>([]);
  const [discount, setDiscount] = useState<Discount>(NO_DISCOUNT);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("full");
  const [method, setMethod] = useState<PaymentMethod>(() => fin.pickMethod());
  const [installments, setInstallments] = useState(1);
  const [partialCents, setPartialCents] = useState<number | null>(null);
  const [receiptTxid, setReceiptTxid] = useState<string | null>(null);
  const [receiptNote, setReceiptNote] = useState<string | null>(null);
  const [saleDate, setSaleDate] = useState(todayDateStr());
  const [dueDate, setDueDate] = useState(todayDateStr());
  const [notes, setNotes] = useState("");
  const [adding, setAdding] = useState<"product" | "service" | "custom" | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [creditBalance, setCreditBalance] = useState(0);
  const [openSales, setOpenSales] = useState<Sale[]>([]);
  const [openSaleIds, setOpenSaleIds] = useState<string[]>([]);
  const [useCredit, setUseCredit] = useState(false);
  const [handedCents, setHandedCents] = useState<number | null>(null);
  const [keepChange, setKeepChange] = useState(false);
  const [reservations, setReservations] = useState<ProductReservation[]>([]);
  // A comanda que esta venda fecha: a aberta pela lista ou a da cliente que foi juntada aqui.
  const [draftId, setDraftId] = useState<string | null>(null);
  const [pickupDate, setPickupDate] = useState("");
  const [customerDrafts, setCustomerDrafts] = useState<SaleDraft[]>([]);
  const [savingDraft, setSavingDraft] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Separado para outros agendamentos e comandas (os desta venda já vêm nas linhas).
  const reserved = useMemo(() => reservedByProduct(reservations, appointment?.id, draftId), [reservations, appointment?.id, draftId]);

  const isCheckout = !!appointment && appointment.status === "CONFIRMED";
  // Ao corrigir, o que a venda antiga baixou do estoque volta antes da nova.
  const returnedStock = useMemo(() => {
    const map: Record<string, number> = {};
    for (const i of correcting?.items ?? []) if (i.type === "product" && i.refId) map[i.refId] = (map[i.refId] ?? 0) + i.quantity;
    return map;
  }, [correcting]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotes("");
    setAdding(null);
    setReceiptNote(null);
    // Atendimento de dia passado (lançado depois): a venda vai para o dia em que aconteceu.
    const pastVisitDate = isCheckout && appointment!.date < todayDateStr() ? appointment!.date : null;
    setSaleDate(prefill?.payment?.date ?? pastVisitDate ?? todayDateStr());
    setDueDate(todayDateStr());
    setCustomerId(appointment?.customerId ?? draft?.customerId ?? prefill?.customerId ?? "");
    setDiscount(draft?.discount ?? amountDiscount(isCheckout ? appointment!.discountCents : 0));
    setDraftId(draft?.id ?? null);
    setPickupDate(draft?.pickupDate ?? "");
    setConfirmDelete(false);
    if (draft?.notes) setNotes(draft.notes);
    setPaymentMode(mode === "pending" ? "open" : "full");
    setMethod(prefill?.payment?.method ?? fin.pickMethod());
    setInstallments(1);
    setReceiptTxid(prefill?.payment?.receiptTxid ?? null);
    setPartialCents(null);
    setUseCredit(false);
    setHandedCents(null);
    setKeepChange(false);
    if (correcting) {
      setSaleDate(correcting.saleDate);
      setCustomerId(correcting.customerId ?? "");
      setDiscount(amountDiscount(correcting.discountCents));
      setNotes(correcting.notes ?? "");
      if (correcting.dueDate) setDueDate(correcting.dueDate);
      if (correcting.paymentMethod) setMethod(correcting.paymentMethod);
      const paidByMethod = correcting.paidCents - correcting.creditCents;
      setPaymentMode(correcting.status === "paid" ? "full" : correcting.paidCents > 0 ? "partial" : "open");
      if (correcting.status === "open" && paidByMethod > 0) setPartialCents(paidByMethod);
    }

    const initial: SaleLine[] = correcting
      ? correcting.items.map((i) => ({
          key: newKey(),
          type: i.type,
          refId: i.refId,
          description: i.description,
          unitPriceCents: i.unitPriceCents,
          quantity: i.quantity,
        }))
      : draft ? draft.items.map((l) => ({ ...l, key: newKey() })) : prefill?.lines ? [...prefill.lines] : [];
    if (isCheckout && appointment) {
      initial.unshift({
        key: newKey(),
        type: "service",
        refId: appointment.serviceId,
        description: appointment.service.name,
        unitPriceCents: appointment.priceCents ?? appointment.service.priceCents ?? 0,
        quantity: 1,
      });
    }
    setLines(initial);

    listActiveProductsAction().then(setProducts);
    setReservations([]);
    listProductReservationsAction().then(setReservations);
    listProfessionalsAction().then((pros) => {
      setProfessionals(pros);
      const fromAppointment = correcting?.professionalId ?? draft?.professionalId ?? appointment?.professionalId;
      setProfessionalId(fromAppointment && pros.some((p) => p.id === fromAppointment) ? fromAppointment : pros[0]?.id ?? "");
    });
    listActiveServicesAction().then(setServices);
    if (!appointment && !correcting?.appointmentId) listCustomersAction().then(setCustomers);
    if (isCheckout && appointment) {
      getAppointmentProductsAction(appointment.id).then((items) =>
        setLines((prev) => [
          ...prev,
          ...items.map((p) => ({
            key: newKey(),
            type: "product" as const,
            refId: p.productId,
            description: p.name,
            unitPriceCents: p.priceCents,
            quantity: p.quantity,
          })),
        ])
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    setCreditBalance(0);
    setUseCredit(false);
    setOpenSales([]);
    setOpenSaleIds([]);
    setCustomerDrafts([]);
    if (!open || !customerId) return;
    let alive = true;
    // O saldo usado na venda corrigida volta ao cliente no cancelamento, então já conta como disponível.
    const returnedCredit = correcting?.customerId === customerId ? correcting.creditCents : 0;
    if (returnedCredit > 0) setUseCredit(true);
    getCustomerCreditBalanceAction(customerId).then((cents) => alive && setCreditBalance(cents + returnedCredit));
    if (!correcting) {
      listOpenSalesAction(customerId).then((list) => alive && setOpenSales(list));
      listSaleDraftsAction(customerId).then((list) => alive && setCustomerDrafts(list));
    }
    return () => {
      alive = false;
    };
  }, [open, customerId, correcting]);

  const subtotal = lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
  const discountCents = discountCentsOf(discount, subtotal);
  const total = Math.max(0, subtotal - discountCents);
  const creditUsed = useCredit && paymentMode !== "open" ? Math.min(creditBalance, total) : 0;
  // O que entra agora pela forma de pagamento; o saldo usado não passa pelo caixa.
  const cashNow = paymentMode === "full" ? total - creditUsed : paymentMode === "partial" ? partialCents ?? 0 : 0;
  const paidNow = paymentMode === "open" ? 0 : cashNow + creditUsed;
  // Contas antigas do cliente pagas junto (0035): só quando ele paga tudo agora.
  const joinedSales = paymentMode === "full" ? openSales.filter((s) => openSaleIds.includes(s.id)) : [];
  const joinedCents = joinedSales.reduce((s, x) => s + openAmount(x), 0);
  const receiveNow = cashNow + joinedCents;
  const changeCents = paymentMode === "full" && method === "dinheiro" && receiveNow > 0 && handedCents != null ? handedCents - receiveNow : 0;
  // O troco é guardado pela venda nova, que precisa ter recebido algo pela forma de pagamento.
  const canKeepChange = !!customerId && cashNow > 0;
  const changeToCredit = keepChange && canKeepChange && changeCents > 0 ? changeCents : 0;

  function stockLeft(productId: string, exceptKey?: string) {
    const product = products.find((p) => p.id === productId);
    const used = lines.filter((l) => l.refId === productId && l.key !== exceptKey).reduce((s, l) => s + l.quantity, 0);
    return (product?.stockQuantity ?? 0) + (returnedStock[productId] ?? 0) - (reserved[productId] ?? 0) - used;
  }

  /** `stockChecked`: a contagem acabou de ser corrigida e o `products` desta renderização ainda é o antigo. */
  function addProduct(product: Product, quantity = 1, stockChecked = false) {
    setError(null);
    if (!stockChecked && stockLeft(product.id) < quantity) {
      const held = reserved[product.id] ?? 0;
      setError(
        `"${product.name}" está sem estoque suficiente (restam ${Math.max(0, stockLeft(product.id))}${held ? `; ${held} separado${held > 1 ? "s" : ""} para outros clientes` : ""}).`
      );
      return;
    }
    setLines((prev) => {
      const existing = prev.find((l) => l.type === "product" && l.refId === product.id);
      if (existing) return prev.map((l) => (l === existing ? { ...l, quantity: l.quantity + quantity } : l));
      return [
        ...prev,
        { key: newKey(), type: "product", refId: product.id, description: product.name, unitPriceCents: product.priceCents, quantity },
      ];
    });
    setAdding(null);
  }

  function addService(service: Service) {
    setLines((prev) => [
      ...prev,
      { key: newKey(), type: "service", refId: service.id, description: service.name, unitPriceCents: service.priceCents ?? 0, quantity: 1 },
    ]);
    setAdding(null);
  }

  function updateLine(key: string, changes: Partial<SaleLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...changes } : l)));
  }

  function changeQty(line: SaleLine, delta: number) {
    const quantity = line.quantity + delta;
    if (quantity < 1) return;
    if (line.type === "product" && line.refId && delta > 0 && stockLeft(line.refId, line.key) < quantity) {
      setError(`"${line.description}" não tem mais unidades em estoque.`);
      return;
    }
    setError(null);
    updateLine(line.key, { quantity });
  }

  function handleBarcode(code: string) {
    setScannerOpen(false);
    const product = products.find((p) => p.barcode === code);
    if (product) addProduct(product);
    else setError(`O código ${code} não está cadastrado em nenhum produto. Cadastre em Estoque e tente de novo.`);
  }

  /** Traz os itens da comanda da cliente para esta venda; ao fechar, a comanda some junto. */
  function joinDraft(d: SaleDraft) {
    setError(null);
    setLines((prev) => {
      const next = [...prev];
      for (const item of d.items) {
        const same = item.type === "product" ? next.find((l) => l.type === "product" && l.refId === item.refId) : null;
        if (same) next[next.indexOf(same)] = { ...same, quantity: same.quantity + item.quantity };
        else next.push({ ...item, key: newKey() });
      }
      return next;
    });
    if (d.discount && discountCents === 0) setDiscount(d.discount);
    if (d.notes && !notes.trim()) setNotes(d.notes);
    setPickupDate(d.pickupDate ?? "");
    setDraftId(d.id);
  }

  function draftLinesError() {
    if (lines.length === 0) return "Adicione ao menos um item.";
    if (lines.some((l) => l.type === "custom" && !l.description.trim())) return "Descreva o item avulso.";
    return null;
  }

  const selectedCustomer = customers.find((c) => c.id === customerId);
  const customerName = appointment?.customer.fullName ?? selectedCustomer?.fullName ?? draft?.customerName ?? "";
  const customerPhone = appointment?.customer.phone ?? selectedCustomer?.phone ?? draft?.customerPhone ?? "";

  async function printTab() {
    const problem = draftLinesError();
    if (problem) return setError(problem);
    setError(null);
    setPrinting(true);
    try {
      await makeTabSlip(
        {
          customerName,
          customerPhone,
          lines,
          discountCents,
          pickupDate: pickupDate || null,
          serviceInfo: appointment ? `${appointment.service.name} · ${formatChipDatePtBR(appointment.date)} às ${appointment.startTime}` : null,
        },
        "print"
      );
    } catch (err) {
      void reportFailure(err);
    } finally {
      setPrinting(false);
    }
  }

  async function saveDraft() {
    const problem = draftLinesError() ?? (!customerId ? "Escolha o cliente: a comanda fica no nome dele." : null);
    if (problem) return setError(problem);
    if (discountCents > subtotal) return setError("O desconto é maior que o valor dos itens.");
    setError(null);
    setSavingDraft(true);
    try {
      const result = await saveSaleDraftAction({
        id: draftId,
        customerId,
        items: lines.map(({ key: _key, ...l }) => ({ ...l, description: l.description.trim() })),
        discount,
        professionalId: professionalId || null,
        pickupDate: pickupDate || null,
        notes: notes || null,
      });
      if (!result.ok) return setError(result.error);
      onCompleted();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSavingDraft(false);
    }
  }

  async function deleteDraft() {
    if (!draftId) return;
    setSavingDraft(true);
    try {
      await deleteSaleDraftAction(draftId);
      onCompleted();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleSubmit() {
    setError(null);
    if (lines.length === 0) return setError("Adicione ao menos um item.");
    if (lines.some((l) => l.type === "custom" && !l.description.trim())) return setError("Descreva o item avulso.");
    if (discountCents > subtotal) return setError("O desconto é maior que o valor dos itens.");
    if (paymentMode === "partial" && (paidNow <= 0 || paidNow >= total)) {
      return setError("No pagamento parcial, o valor recebido deve ser menor que o total.");
    }
    if (changeCents < 0) return setError("O valor entregue é menor do que falta pagar.");
    if (paymentMode !== "full" && !customerId) {
      return setError("Para deixar valor em aberto, escolha o cliente — é dele que vai ser cobrado.");
    }

    const items: SaleLineInput[] = lines.map((l) =>
      l.type === "product"
        ? { type: "product", productId: l.refId!, quantity: l.quantity, unitPriceCents: l.unitPriceCents }
        : l.type === "service"
          ? { type: "service", serviceId: l.refId!, unitPriceCents: l.unitPriceCents, quantity: l.quantity }
          : { type: "custom", description: l.description.trim(), unitPriceCents: l.unitPriceCents, quantity: l.quantity }
    );

    setSubmitting(true);
    try {
      const result = await registerSaleAction({
        appointmentId: appointment?.id ?? correcting?.appointmentId ?? null,
        customerId: customerId || null,
        saleDate,
        dueDate: paymentMode === "full" ? null : dueDate,
        discountCents,
        notes: notes || null,
        professionalId: professionalId || null,
        items,
        payment:
          paidNow > 0 || joinedCents > 0
            ? {
                amountCents: cashNow,
                method,
                installments: method === "cartao_credito" ? installments : null,
                receiptTxid,
                creditCents: creditUsed,
                changeToCreditCents: changeToCredit,
              }
            : null,
        openSales: joinedSales.length ? { saleIds: joinedSales.map((s) => s.id), amountCents: joinedCents } : null,
        draftId: correcting ? null : draftId,
        correctsSaleId: correcting?.id ?? null,
      });
      if (!result.ok) return setError(result.error);
      onCompleted();
    } catch (err) {
      setError((await reportFailure(err, { shownByScreen: true })).title);
    } finally {
      setSubmitting(false);
    }
  }

  const title = correcting
    ? "Corrigir venda"
    : isCheckout
      ? "Finalizar atendimento"
      : mode === "pending"
        ? "Lançar pendência"
        : draft
          ? "Comanda aberta"
          : "Nova venda";
  // Guardar sem fechar é da venda solta: no atendimento os produtos já ficam separados no próprio agendamento.
  const canKeepOpen = !appointment && !correcting && mode === "sale";
  const otherDrafts = draftId ? [] : customerDrafts;

  return (
    <Modal open={open} onClose={onClose} title={title} widthClassName="max-w-2xl">
      <div className="space-y-5">
        {mode === "pending" ? (
          <p className="rounded-xl bg-brand-gold/15 p-3 text-sm text-brand-graphite/80">
            Use quando o cliente levou algo e não pagou. O produto sai do estoque agora e o valor fica em
            <strong> Contas a receber</strong> até ele pagar.
          </p>
        ) : null}
        {draft ? (
          <p className="rounded-xl bg-brand-cream/60 p-3 text-sm text-brand-graphite/80">
            Comanda aberta em {formatChipDatePtBR(salonDateOf(draft.createdAt))}. Pode mexer nos itens e imprimir de novo.
            Quando a cliente pagar, escolha o pagamento e clique em <strong>Fechar venda</strong>.
          </p>
        ) : null}

        {correcting ? (
          <p className="rounded-xl bg-brand-cream/60 p-3 text-sm text-brand-graphite/80">
            Arrume o que estiver errado e clique em <strong>Salvar correção</strong>. A venda de{" "}
            {formatChipDatePtBR(correcting.saleDate)} é cancelada e esta fica no lugar: o estoque e o caixa acertam sozinhos
            {correcting.paidCents > 0 ? " (o que foi recebido é estornado e entra de novo como está aqui)" : ""}.
          </p>
        ) : null}

        <div>
          <FieldLabel>Cliente</FieldLabel>
          {correcting?.appointmentId ? (
            <p className="rounded-xl border border-brand-beige bg-brand-cream/40 px-4 py-2.5 text-sm font-medium text-brand-graphite">
              {correcting.customer?.fullName ?? "Cliente do atendimento"}
              <span className="font-normal text-brand-graphite/70"> · venda do atendimento</span>
            </p>
          ) : appointment ? (
            <p className="rounded-xl border border-brand-beige bg-brand-cream/40 px-4 py-2.5 text-sm font-medium text-brand-graphite">
              {appointment.customer.fullName}
              <span className="font-normal text-brand-graphite/70"> · {appointment.service.name}</span>
            </p>
          ) : (
            <CustomerPicker customers={customers} value={customerId} onChange={setCustomerId} />
          )}
          {otherDrafts.map((d) => (
            <div key={d.id} className="mt-2 rounded-xl border border-brand-beige bg-brand-cream/40 p-3 text-sm text-brand-graphite">
              <p className="flex items-center gap-2 font-medium">
                <ClipboardList size={15} className="shrink-0 text-brand-moss" aria-hidden="true" />
                Tem comanda aberta desde {formatChipDatePtBR(salonDateOf(d.createdAt))}
              </p>
              <p className="mt-0.5 text-brand-graphite/80">
                {d.items.map((i) => `${i.quantity}× ${i.description}`).join(", ")} · {formatBRL(draftTotals(d).total)}
              </p>
              <Button type="button" variant="secondary" className="mt-2 !px-3 !py-1.5 text-xs" onClick={() => joinDraft(d)}>
                <Plus size={14} aria-hidden="true" /> Juntar nesta venda
              </Button>
            </div>
          ))}
        </div>

        <div>
          <FieldLabel>Itens</FieldLabel>
          {lines.length === 0 ? (
            <p className="rounded-xl border border-dashed border-brand-beige px-4 py-4 text-center text-sm text-brand-graphite/70">
              Nenhum item. Adicione um produto, serviço ou item avulso.
            </p>
          ) : (
            <ul className="space-y-2">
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
                      <p className="flex min-w-0 items-center gap-2 text-sm font-medium text-brand-graphite">
                        {line.type === "product" ? (
                          <Package size={15} className="shrink-0 text-brand-moss" />
                        ) : (
                          <Scissors size={15} className="shrink-0 text-brand-moss" />
                        )}
                        <span className="truncate">{line.description}</span>
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                      className="-m-1 shrink-0 rounded-lg p-1.5 text-brand-graphite/70 hover:text-red-600"
                      aria-label={`Remover ${line.description}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <div className="flex items-center rounded-full border border-brand-beige">
                      <button type="button" onClick={() => changeQty(line, -1)} className="p-2 text-brand-graphite/70" aria-label="Diminuir">
                        <Minus size={14} />
                      </button>
                      <span className="w-6 text-center text-sm tabular-nums">{line.quantity}</span>
                      <button type="button" onClick={() => changeQty(line, 1)} className="p-2 text-brand-graphite/70" aria-label="Aumentar">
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

          {adding === "product" ? (
            <ProductSearch
              products={products}
              stockLeft={stockLeft}
              reservedOf={(id) => reserved[id] ?? 0}
              onPick={(p) => addProduct(p)}
              onCancel={() => setAdding(null)}
              onFixStock={async (product, quantity) => {
                const result = await setProductStockAction(product.id, quantity, product.stockQuantity);
                if (!result.ok) return result.error;
                const fixed = result.product;
                setProducts((prev) => prev.map((p) => (p.id === fixed.id ? fixed : p)));
                if (quantity > 0) addProduct(fixed, 1, true);
                return null;
              }}
            />
          ) : adding === "service" ? (
            <div className="mt-3 flex gap-2">
              <SearchSelect
                className="flex-1"
                autoFocus
                value=""
                onChange={(id) => {
                  const s = services.find((x) => x.id === id);
                  if (s) addService(s);
                }}
                placeholder="Digite para buscar o serviço"
                emptyText="Nenhum serviço encontrado."
                options={services.map((s) => ({
                  value: s.id,
                  label: s.name,
                  hint: s.priceCents != null ? formatBRL(s.priceCents) : undefined,
                }))}
              />
              <Button type="button" variant="ghost" onClick={() => setAdding(null)}>
                Cancelar
              </Button>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="secondary" className="!px-3 !py-2 text-xs" onClick={() => setAdding("product")}>
                <Package size={14} /> Produto
              </Button>
              <Button type="button" variant="secondary" className="!px-3 !py-2 text-xs" onClick={() => setScannerOpen(true)}>
                <ScanBarcode size={14} /> Ler código
              </Button>
              <Button type="button" variant="secondary" className="!px-3 !py-2 text-xs" onClick={() => setAdding("service")}>
                <Scissors size={14} /> Serviço
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="!px-3 !py-2 text-xs"
                onClick={() =>
                  setLines((prev) => [...prev, { key: newKey(), type: "custom", refId: null, description: "", unitPriceCents: 0, quantity: 1 }])
                }
              >
                <PenLine size={14} /> Item avulso
              </Button>
            </div>
          )}
        </div>

        {professionals.length > 1 ? (
          <div>
            <FieldLabel htmlFor="sale-professional">Quem vendeu</FieldLabel>
            <Select id="sale-professional" value={professionalId} onChange={(e) => setProfessionalId(e.target.value)}>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-brand-graphite/70">A comissão da venda vai para essa pessoa.</p>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="sale-discount">Desconto</FieldLabel>
            <DiscountInput id="sale-discount" value={discount} onChange={setDiscount} baseCents={subtotal} />
          </div>
          <div>
            <FieldLabel htmlFor="sale-date">Data da venda</FieldLabel>
            <Input id="sale-date" type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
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

        <div data-guia="comanda" className="rounded-xl border border-dashed border-brand-beige p-3">
          <p className="flex items-center gap-2 text-sm font-medium text-brand-graphite">
            <PackageCheck size={16} className="shrink-0 text-brand-moss" aria-hidden="true" />
            {canKeepOpen ? "Ainda não vai pagar?" : "Imprimir sem fechar"}
          </p>
          <p className="mt-0.5 text-xs text-brand-graphite/70">
            {canKeepOpen
              ? "Guarde como comanda: os produtos ficam separados (o estoque só baixa quando fechar), dá para imprimir para a sacola e acrescentar itens depois."
              : "Imprime a comanda com os itens e o total, sem registrar nada. A venda continua aberta nesta tela."}
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            {canKeepOpen ? (
              <div className="w-44">
                <FieldLabel htmlFor="sale-pickup">Vai retirar em (opcional)</FieldLabel>
                <Input id="sale-pickup" type="date" className="!py-2" value={pickupDate} onChange={(e) => setPickupDate(e.target.value)} />
              </div>
            ) : null}
            <Button type="button" variant="secondary" className="!py-2" onClick={printTab} disabled={printing || lines.length === 0}>
              {printing ? <Loader2 size={15} className="animate-spin" /> : <Printer size={15} aria-hidden="true" />}
              {printing ? "Preparando..." : "Imprimir comanda"}
            </Button>
            {canKeepOpen ? (
              <Button type="button" variant="secondary" className="!py-2" onClick={saveDraft} disabled={savingDraft || submitting}>
                <ClipboardList size={15} aria-hidden="true" />
                {savingDraft ? "Guardando..." : draftId ? "Guardar comanda" : "Guardar sem fechar"}
              </Button>
            ) : null}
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

          {paymentMode !== "open" && creditBalance > 0 ? (
            <label className="flex items-start gap-3 rounded-xl border border-brand-beige p-3 text-sm text-brand-graphite">
              <input
                type="checkbox"
                checked={useCredit}
                onChange={(e) => setUseCredit(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-brand-beige accent-brand-forest"
              />
              <span>
                Usar o saldo do cliente (<strong className="tabular-nums">{formatBRL(creditBalance)}</strong> guardado)
                {creditUsed > 0 ? (
                  <span className="block text-xs text-brand-graphite/70">
                    Pago com saldo: {formatBRL(creditUsed)}
                    {paymentMode === "full" ? ` · falta pagar ${formatBRL(total - creditUsed)}` : ""}
                  </span>
                ) : null}
              </span>
            </label>
          ) : null}

          {paymentMode === "full" ? (
            <OpenSalesPicker
              sales={openSales}
              selectedIds={openSaleIds}
              onChange={setOpenSaleIds}
              label="Este cliente tem conta em aberto. Marque para receber junto:"
            />
          ) : null}
          {joinedSales.length > 0 ? (
            <p role="status" className="flex items-baseline justify-between gap-3 text-sm text-brand-graphite">
              <span>
                Receber agora
                <span className="block text-xs text-brand-graphite/70">
                  {formatBRL(cashNow)} desta venda + {formatBRL(joinedCents)} em aberto
                </span>
              </span>
              <strong className="text-xl tabular-nums">{formatBRL(receiveNow)}</strong>
            </p>
          ) : null}

          {paymentMode !== "open" && !(paymentMode === "full" && receiveNow === 0 && creditUsed > 0) ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="sale-method">Forma de pagamento</FieldLabel>
                <Select id="sale-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                  {fin.methodChoices(method).map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </div>
              <InstallmentsSelect id="sale-installments" method={method} installments={installments} onChange={setInstallments} />
              {paymentMode === "partial" ? (
                <div>
                  <FieldLabel htmlFor="sale-partial">{creditUsed > 0 ? "Valor recebido (fora o saldo)" : "Valor recebido"}</FieldLabel>
                  <MoneyInput id="sale-partial" value={partialCents} allowEmpty onChange={setPartialCents} />
                </div>
              ) : null}
              {paymentMode === "full" && method === "dinheiro" ? (
                <div>
                  <FieldLabel htmlFor="sale-handed">Valor entregue (opcional)</FieldLabel>
                  <MoneyInput id="sale-handed" value={handedCents} allowEmpty onChange={setHandedCents} />
                </div>
              ) : null}
            </div>
          ) : null}

          {paymentMode !== "open" && receiveNow > 0 ? (
            <CardFeeNotice method={method} installments={installments} amountCents={receiveNow} />
          ) : null}

          {changeCents > 0 ? (
            <div className="rounded-xl bg-brand-cream/60 p-3 text-sm text-brand-graphite">
              <p>
                Troco: <strong className="tabular-nums">{formatBRL(changeCents)}</strong>
              </p>
              <label className="mt-2 flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={keepChange && canKeepChange}
                  disabled={!canKeepChange}
                  onChange={(e) => setKeepChange(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-brand-beige accent-brand-forest"
                />
                <span>
                  Sem troco agora: guardar {formatBRL(changeCents)} como saldo do cliente
                  <span className="block text-xs text-brand-graphite/70">
                    {!customerId
                      ? "Escolha o cliente para guardar o troco no nome dele."
                      : !canKeepChange
                        ? "Para guardar este troco, use o Saldo do cliente na ficha dele."
                        : `Entram ${formatBRL(receiveNow + changeCents)} no caixa, e o troco fica para a próxima vez.`}
                  </span>
                </span>
              </label>
            </div>
          ) : null}

          {paymentMode !== "full" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="sale-due">Cobrar até</FieldLabel>
                <Input id="sale-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
              <p className="self-end pb-3 text-sm text-brand-graphite/70">
                Fica a receber: <strong className="tabular-nums">{formatBRL(Math.max(0, total - paidNow))}</strong>
              </p>
            </div>
          ) : null}

          {paymentMode !== "open" ? (
            <ReceiptButton
              label="Ler comprovante (Pix, maquininha)"
              onRead={({ data }) => {
                setMethod(data.method === "dinheiro" ? "dinheiro" : data.method);
                setReceiptTxid(data.transactionId);
                if (data.date) setSaleDate(data.date);
                const due = total + joinedCents;
                // Não cobre as contas antigas marcadas: fica só esta venda.
                if (data.amountCents != null && data.amountCents < due) setOpenSaleIds([]);
                if (data.amountCents != null && data.amountCents < total) {
                  setPaymentMode("partial");
                  setPartialCents(data.amountCents);
                }
                setReceiptNote(
                  data.amountCents == null
                    ? "Comprovante lido, mas sem valor legível — confira."
                    : data.amountCents === due
                      ? `Comprovante de ${formatBRL(data.amountCents)} confere com o total.`
                      : data.amountCents < total
                        ? `Comprovante de ${formatBRL(data.amountCents)}: marquei como pago em parte.`
                        : data.amountCents < due
                          ? `O comprovante de ${formatBRL(data.amountCents)} não cobre as contas em aberto, então desmarquei. Para receber parte delas, use Contas a receber.`
                        : `Atenção: o comprovante é de ${formatBRL(data.amountCents)}, maior que o total.`
                );
              }}
            />
          ) : null}
          {receiptNote ? <p className="text-sm text-brand-moss">{receiptNote}</p> : null}
        </fieldset>

        <div>
          <FieldLabel htmlFor="sale-notes">Observações (opcional)</FieldLabel>
          <Textarea id="sale-notes" rows={2} className="!min-h-0" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}

        <div className="flex flex-wrap items-center justify-end gap-3">
          {draft && !correcting && draftId === draft.id ? (
            confirmDelete ? (
              <span className="mr-auto flex flex-wrap items-center gap-2 text-sm text-brand-graphite">
                Excluir a comanda? Os produtos voltam a ficar livres.
                <Button type="button" variant="secondary" className="!px-3 !py-1.5 text-xs" onClick={deleteDraft} disabled={savingDraft}>
                  Sim, excluir
                </Button>
                <Button type="button" variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => setConfirmDelete(false)}>
                  Não
                </Button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="mr-auto text-sm text-brand-graphite/70 underline-offset-2 hover:text-red-700 hover:underline"
              >
                Cliente desistiu? Excluir comanda
              </button>
            )
          ) : null}
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleSubmit} disabled={submitting || savingDraft}>
            {submitting ? "Salvando..." : correcting ? "Salvar correção" : isCheckout ? "Finalizar" : draftId ? "Fechar venda" : "Registrar"}
          </Button>
        </div>
      </div>

      <BarcodeScanner open={scannerOpen} onClose={() => setScannerOpen(false)} onDetected={handleBarcode} />
    </Modal>
  );
}

function stockText(left: number, held: number) {
  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  if (!held) return left > 0 ? `${left} em estoque` : "sem estoque";
  return left > 0 ? `${plural(left, "livre")} · ${plural(held, "separado")}` : `${plural(held, "separado")}, nenhum livre`;
}

export function ProductSearch({
  products,
  stockLeft,
  reservedOf,
  onPick,
  onCancel,
  onFixStock,
}: {
  products: Product[];
  stockLeft: (id: string) => number;
  /** Unidades separadas para outros agendamentos, só para mostrar ("2 separados"). */
  reservedOf?: (id: string) => number;
  onPick: (p: Product) => void;
  onCancel: () => void;
  /**
   * Produto zerado no sistema mas que está na prateleira: com isto, ele deixa de ficar travado e
   * a tela pergunta a contagem certa. Devolve a mensagem de erro, ou null se corrigiu.
   */
  onFixStock?: (p: Product, quantity: number) => Promise<string | null>;
}) {
  const [query, setQuery] = useState("");
  const [fixing, setFixing] = useState<Product | null>(null);
  const [fixQty, setFixQty] = useState("1");
  const [fixError, setFixError] = useState<string | null>(null);
  const [fixSaving, setFixSaving] = useState(false);

  async function confirmFix() {
    if (!fixing || !onFixStock) return;
    const quantity = Number(fixQty);
    if (!Number.isInteger(quantity) || quantity < 0) return setFixError("Digite quantas unidades tem, em número inteiro.");
    setFixSaving(true);
    try {
      setFixError(null);
      const error = await onFixStock(fixing, quantity);
      if (error) return setFixError(error);
      setFixing(null);
    } catch (err) {
      void reportFailure(err);
    } finally {
      setFixSaving(false);
    }
  }
  const matches = useMemo(() => {
    const q = query.trim();
    return rankBySearch(products, q, (p) => (p.barcode && p.barcode === q ? 0 : bestScore(q, p.name))).slice(0, 8);
  }, [products, query]);

  return (
    <div className="mt-3 rounded-xl border border-brand-beige p-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-graphite/70" />
          <Input autoFocus className="!py-2 pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar produto" />
        </div>
        <Button type="button" variant="ghost" className="!px-3" onClick={onCancel}>
          Fechar
        </Button>
      </div>
      <ul className="mt-2 max-h-52 overflow-y-auto overscroll-contain">
        {matches.length === 0 ? (
          <li className="px-3 py-2 text-sm text-brand-graphite/70">Nenhum produto encontrado.</li>
        ) : (
          matches.map((p) => {
            const left = stockLeft(p.id);
            const held = reservedOf?.(p.id) ?? 0;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={left <= 0 && (!onFixStock || p.stockQuantity > 0)}
                  onClick={() => {
                    if (left > 0) return onPick(p);
                    setFixing(p);
                    setFixQty("1");
                    setFixError(null);
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-brand-cream disabled:opacity-40"
                >
                  <span className="min-w-0 truncate font-medium text-brand-graphite">{p.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-brand-graphite/70">
                    {formatBRL(p.priceCents)} · {stockText(left, held)}
                  </span>
                </button>
                {fixing?.id === p.id ? (
                  <div className="mx-1 mb-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                    <p>
                      O sistema diz que <strong className="font-medium">{p.name}</strong> acabou. Se tem na prateleira, quantas
                      unidades tem agora (contando a que vai vender)?
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        aria-label={`Unidades de ${p.name} na prateleira`}
                        className="!w-24 !py-2"
                        value={fixQty}
                        onChange={(e) => setFixQty(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void confirmFix();
                          }
                        }}
                      />
                      <Button type="button" className="!py-2" onClick={() => void confirmFix()} disabled={fixSaving}>
                        {fixSaving ? "Corrigindo..." : "Corrigir estoque e adicionar"}
                      </Button>
                      <Button type="button" variant="ghost" className="!py-2" onClick={() => setFixing(null)} disabled={fixSaving}>
                        Voltar
                      </Button>
                    </div>
                    {fixError ? <p className="mt-2 text-red-700">{fixError}</p> : null}
                  </div>
                ) : null}
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
