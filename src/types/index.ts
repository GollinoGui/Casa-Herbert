export type AppointmentStatus =
  | "PENDING"
  | "CONFIRMED"
  | "REJECTED"
  | "CANCELLED"
  | "COMPLETED";

export type BlockReason =
  | "lunch"
  | "personal"
  | "vacation"
  | "holiday"
  | "training"
  | "maintenance"
  | "other";

export interface Service {
  id: string;
  name: string;
  slug: string;
  description: string;
  durationMinutes: number;
  priceCents: number | null;
  isActive: boolean;
  displayOrder: number;
  imageId: string | null;
  imageUrl: string | null;
  imagePosition: ImagePosition | null;
  showOnHome: boolean; // aparece no carrossel "Nossos cuidados" da home
  barcode: string | null;
  /** Retorno sugerido em dias depois do atendimento; null = sem retorno. */
  returnDays: number | null;
  createdAt: string;
  updatedAt: string;
}

/** Recorte da foto quando ela não tem a mesma proporção do espaço (object-position). */
export type ImagePosition = "center" | "top" | "bottom";

export interface Media {
  id: string;
  url: string;
  storagePath: string | null; // null = arquivo estático do site (/public)
  alt: string | null;
  width: number | null;
  height: number | null;
  createdAt: string;
}

export interface ResolvedImage {
  src: string;
  position: ImagePosition | null;
}

export interface SiteImageSlotAssignment {
  slotKey: string;
  mediaId: string;
  url: string;
  position: ImagePosition | null;
}

export interface Customer {
  id: string;
  fullName: string;
  phone: string;
  normalizedPhone: string;
  /** Parente que usa o celular de outra ficha (a titular do número); null = titular. */
  phoneOwnerId: string | null;
  email: string | null;
  notes: string | null;
  /** "YYYY-MM-DD"; ano 1900 = só dia e mês (ver BIRTH_YEAR_UNKNOWN). */
  birthDate: string | null;
  /** Quando a cliente autorizou fotos de acompanhamento; null = sem autorização. */
  photoConsentAt: string | null;
  /** Arquivado: fora das listas e avisos, histórico mantido; null = ativo. */
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Appointment {
  id: string;
  customerId: string;
  serviceId: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  status: AppointmentStatus;
  customerNotes: string | null;
  adminNotes: string | null;
  priceCents: number | null; // valor combinado para este agendamento; null = ainda não definido
  discountCents: number;
  professionalId: string | null;
  /** Regra de lembrete (id) → quando o painel abriu o WhatsApp com ela; remarcar zera. */
  messagesSent: Record<string, string>;
  /** Pacote de onde saiu a sessão; null = atendimento avulso. Ligada e ainda marcada = sessão reservada. */
  customerPackageId: string | null;
  /** Sessão de pacote desmarcada: "counted" = descontada do pacote, "returned" = voltou para o pacote. */
  packageOutcome: PackageOutcome | null;
  /** Cancelado porque a cliente não compareceu. */
  noShow: boolean;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
}

export interface AppointmentWithRelations extends Appointment {
  customer: Customer;
  service: Service;
  /** Posição da sessão no pacote ("2 de 4"); number null = desmarcada que voltou ao pacote. */
  packageSession?: { number: number | null; total: number } | null;
}

/** Uma sessão de pacote, como aparece na lista do card do pacote. */
export interface PackageSession {
  appointmentId: string;
  /** Ordem entre as sessões que ocupam vaga; null = desmarcada que voltou para o pacote. */
  number: number | null;
  total: number;
  date: string;
  startTime: string;
  status: AppointmentStatus;
  packageOutcome: PackageOutcome | null;
  noShow: boolean;
}

export interface Product {
  id: string;
  name: string;
  priceCents: number; // diferente de Service.priceCents: aqui não é nullable
  stockQuantity: number;
  isActive: boolean;
  description: string;
  imageId: string | null;
  imageUrl: string | null;
  imagePosition: ImagePosition | null;
  /** Aparece na página /produtos e no chat simulado da home. */
  showOnSite: boolean;
  barcode: string | null;
  /** Último custo de compra; null = nunca comprado pelo painel. */
  costCents: number | null;
  /** Com estoque igual ou abaixo disso, avisa no Início; null = sem aviso. */
  minStock: number | null;
  /** Marca do produto; consignada = o salão repassa à marca o valor menos a comissão. */
  brandId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SaleItemType = "service" | "product";

export type PaymentMethod = "dinheiro" | "pix" | "cartao_credito" | "cartao_debito" | "outro";

export interface SaleItem {
  type: SaleItemType;
  refId: string | null; // serviceId ou productId; null para linha de serviço sem vínculo
  description: string; // snapshot — sobrevive a renomeação/alteração de preço do produto/serviço depois
  unitPriceCents: number;
  quantity: number;
  totalCents: number;
}

export type SaleStatus = "open" | "paid" | "cancelled";

export interface Sale {
  id: string;
  appointmentId: string | null; // null = venda avulsa
  customerId: string | null;
  /** Quem vendeu (comissão). */
  professionalId: string | null;
  customer: { id: string; fullName: string; phone: string } | null;
  items: SaleItem[];
  discountCents: number;
  totalCents: number; // já com desconto
  paidCents: number;
  /** Parte do pago que veio do saldo do cliente (não passou pelo caixa). */
  creditCents: number;
  status: SaleStatus;
  paymentMethod: PaymentMethod | null; // última forma usada; null = nada recebido ainda
  notes: string | null;
  saleDate: string; // YYYY-MM-DD
  dueDate: string | null; // só para vendas em aberto
  paidAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

/** Pagamento de uma venda como entrou no caixa (estornados ficam de fora). */
export interface SalePayment {
  id: string;
  saleId: string;
  date: string;
  amountCents: number;
  method: PaymentMethod | null;
  installments: number | null;
}

export interface AppointmentProduct {
  productId: string;
  quantity: number;
  name: string;
  priceCents: number;
}

/** Produtos separados: de um agendamento ainda por vir (pendente ou confirmado) ou de uma comanda aberta. */
export interface ProductReservation {
  /** Id do agendamento ou da comanda (uuid, não se repete entre os dois). */
  id: string;
  source: "appointment" | "tab";
  /** Dia do horário; na comanda, o dia combinado para retirar (pode faltar). */
  date: string | null;
  startTime: string | null;
  status: AppointmentStatus | null;
  customerName: string;
  customerPhone: string;
  serviceName: string;
  items: AppointmentProduct[];
}

/** Linha da comanda, no formato da tela de venda. */
export interface SaleDraftLine {
  type: "service" | "product" | "custom";
  refId: string | null;
  description: string;
  unitPriceCents: number;
  quantity: number;
}

/** Comanda aberta (0037): venda montada que ainda não foi fechada. Não mexe em estoque nem em dinheiro. */
export interface SaleDraft {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  items: SaleDraftLine[];
  /** Igual ao `Discount` de utils/discount: a porcentagem acompanha os itens. */
  discount: { kind: "amount"; cents: number } | { kind: "percent"; bps: number } | null;
  professionalId: string | null;
  /** Dia combinado para a cliente passar e retirar. */
  pickupDate: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Linha da receita de consumo do serviço: quanto se gasta do produto por atendimento (aceita fração). */
export interface ServiceProduct {
  productId: string;
  quantity: number;
  name: string;
}

export interface Professional {
  id: string;
  name: string;
  isActive: boolean;
}

export interface Brand {
  id: string;
  name: string;
  isConsigned: boolean;
  /** Comissão que a marca deixa no salão, em centésimos de % (1000 = 10%). */
  commissionBps: number;
  isActive: boolean;
}

export type CommissionScope = "service_default" | "product_default" | "service" | "product" | "brand";

export interface CommissionRule {
  id: string;
  /** null = vale para todos os profissionais. */
  professionalId: string | null;
  scope: CommissionScope;
  refId: string | null;
  rateBps: number;
}

export type CashDirection = "in" | "out";

/** Saldo do cliente (0026): + entrou no saldo, − saiu. */
export type CustomerCreditKind = "troco" | "entrada" | "uso" | "estorno" | "devolucao";

export interface CustomerCreditEntry {
  id: string;
  amountCents: number;
  kind: CustomerCreditKind;
  saleId: string | null;
  description: string;
  createdAt: string;
}

export interface CashEntry {
  id: string;
  entryDate: string;
  direction: CashDirection;
  amountCents: number;
  category: string;
  description: string;
  paymentMethod: PaymentMethod | null;
  saleId: string | null;
  payableId: string | null;
  customerId: string | null;
  customerName: string | null;
  receiptTxid: string | null;
  reversalOf: string | null;
  /** Já tem um estorno lançado contra ele. */
  reversed: boolean;
  /** Conta paga com o saldo que sobrou dos meses anteriores, não com o que entrou no mês. */
  fromReserve: boolean;
  /** Taxa da maquininha (ou o estorno dela): a entrada que a gerou. */
  feeOf: string | null;
  /** Saídas e seus estornos: de onde saiu o dinheiro (0029). */
  source: "caixa" | "banco" | "cartao_proprio" | null;
  createdAt: string;
}

export type PayableStatus = "open" | "paid" | "cancelled";

/** fixa = conta fixa do mês; variavel = material, conserto, compra; investimento = reforma, equipamento. */
export type PayableKind = "fixa" | "variavel" | "investimento";

export interface Payable {
  id: string;
  description: string;
  category: string;
  supplier: string | null;
  amountCents: number;
  /** Já pago (parciais + quitação). Em aberto falta amountCents − paidCents. */
  paidCents: number;
  /** Valor antes de quitar com juros/desconto; o "desfazer" volta a ele. */
  originalAmountCents: number | null;
  dueDate: string;
  status: PayableStatus;
  paidOn: string | null;
  paymentMethod: PaymentMethod | null;
  recurringBillId: string | null;
  purchaseId: string | null;
  notes: string | null;
  kind: PayableKind;
  /** Parcela "2 de 3"; null quando é à vista. */
  installmentNo: number | null;
  installmentTotal: number | null;
  createdAt: string;
}

export interface RecurringBill {
  id: string;
  description: string;
  category: string;
  supplier: string | null;
  amountCents: number;
  dueDay: number;
  isActive: boolean;
  startsOn: string;
}

export interface PurchaseItem {
  productId: string | null;
  description: string;
  quantity: number;
  unitCostCents: number;
  totalCents: number;
}

export interface Purchase {
  id: string;
  supplier: string | null;
  purchaseDate: string;
  totalCents: number;
  notes: string | null;
  items: PurchaseItem[];
  payable: { id: string; status: PayableStatus; dueDate: string } | null;
  createdAt: string;
}

export interface TimeRange {
  startTime: string; // HH:mm
  endTime: string; // HH:mm
}

export interface BusinessHourRule {
  id: string;
  weekday: number; // 0 = Sunday .. 6 = Saturday
  startTime: string;
  endTime: string;
  isActive: boolean;
}

export interface SpecialHours {
  id: string;
  date: string; // YYYY-MM-DD
  isClosed: boolean;
  reason: string | null;
  ranges: TimeRange[];
}

export interface BlockedSlot {
  id: string;
  startDate: string;
  endDate: string;
  isFullDay: boolean;
  startTime: string | null;
  endTime: string | null;
  reason: BlockReason;
  notes: string | null;
  createdAt: string;
}

export interface Settings {
  minAdvanceDays: number;
  bufferMinutes: number;
  slotStepMinutes: number;
  pendingExpiryHours: number;
  defaultDurationMinutes: number;
  whatsappNumber: string; // digits only, with country code, e.g. 5516991479968
  salonAddress: string;
  salonTimezone: string;
  /** URL completa; vazio = o site não mostra o link. */
  instagramUrl: string;
  facebookUrl: string;
  /** Faixa acima do menu; vazio = sem faixa. */
  announcementText: string;
  /** Caminho interno ("/agendar") ou URL completa; vazio = faixa sem link. */
  announcementLink: string;
  /** "YYYY-MM-DD", último dia em que a faixa aparece; vazio = sem prazo. */
  announcementUntil: string;
  messageTemplates: {
    confirmed: string;
    rejected: string;
    cancelled: string;
    /** Parabéns pelo aniversário (bloco do Início). */
    birthday: string;
    /** Convite para voltar, para quem não vem há um tempo. */
    comeback: string;
    /** Antigo lembrete de véspera; virou a regra "vespera" de settings.reminder_rules (0022). */
    reminder: string;
    /** Hora do retorno sugerido pelo serviço. Aceita {servico}. */
    returnDue: string;
  };
}

export interface Testimonial {
  id: string;
  customerName: string;
  rating: number;
  content: string;
  isPublished: boolean;
  displayOrder: number;
  createdAt: string;
}

export interface GalleryItem {
  id: string;
  caption: string | null;
  category: string;
  mediaId: string | null;
  imageUrl: string | null;
  isPublished: boolean;
  displayOrder: number;
  createdAt: string;
}

export type SlotUnavailableReason =
  | "PAST_DATE"
  | "TOO_SOON"
  | "CLOSED"
  | "FULLY_BOOKED";

export interface AvailabilityResult {
  bookable: boolean;
  reason?: SlotUnavailableReason;
  slots: TimeRange[];
}

export interface ServicePackage {
  id: string;
  name: string;
  serviceId: string;
  serviceName: string;
  sessions: number;
  priceCents: number;
  /** Validade em dias a partir da venda; null = sem validade. */
  validDays: number | null;
  isActive: boolean;
}

export type CustomerPackageStatus = "active" | "finished" | "cancelled";

export type PackageOutcome = "counted" | "returned";

export interface CustomerPackage {
  id: string;
  customerId: string;
  customerName: string;
  serviceId: string;
  serviceName: string;
  name: string;
  sessionsTotal: number;
  /** Concluídas + desmarcadas que contaram. */
  sessionsUsed: number;
  /** Agendadas e ainda por acontecer. Livres = total − usadas − agendadas. */
  sessionsScheduled: number;
  /** Valor de cada sessão fixado na venda (preço do pacote menos desconto, dividido pelas sessões). */
  sessionValueCents: number;
  saleId: string;
  /** Quanto a cliente já pagou da venda do pacote. */
  receivedCents: number;
  status: CustomerPackageStatus;
  expiresOn: string | null;
  createdAt: string;
}

export interface CashDrawerPreview {
  firstClosing: boolean;
  previousAt: string | null;
  /** Há abertura depois do último fechamento: o esperado parte dela. */
  isOpen: boolean;
  openedAt: string | null;
  openingCents: number;
  cashInCents: number;
  cashOutCents: number;
  expectedCents: number;
}

export interface CashClosing {
  id: string;
  closingDate: string;
  openingCents: number;
  cashInCents: number;
  cashOutCents: number;
  expectedCents: number;
  countedCents: number;
  withdrawnCents: number;
  differenceCents: number;
  /** Diferença lançada no livro-caixa como ajuste. */
  posted: boolean;
  notes: string | null;
  createdAt: string;
}

export interface CashOpening {
  id: string;
  openingDate: string;
  /** null quando ainda não havia fechamento para comparar. */
  expectedCents: number | null;
  countedCents: number;
  differenceCents: number | null;
  posted: boolean;
  notes: string | null;
  /** Aberto sozinho pela primeira venda/recebimento com o caixa fechado (0031). */
  automatic: boolean;
  createdAt: string;
}

export type WaitlistPeriod = "any" | "morning" | "afternoon";
export type WaitlistStatus = "waiting" | "scheduled" | "cancelled";

export interface WaitlistEntry {
  id: string;
  customer: Pick<Customer, "id" | "fullName" | "phone">;
  serviceId: string | null;
  serviceName: string | null;
  desiredDate: string;
  period: WaitlistPeriod;
  notes: string | null;
  status: WaitlistStatus;
  createdAt: string;
}

export interface CustomerRecordPhoto {
  id: string;
  /** URL assinada, válida por pouco tempo. */
  url: string | null;
}

export interface CustomerRecord {
  id: string;
  customerId: string;
  date: string;
  appointmentId: string | null;
  notes: string | null;
  photos: CustomerRecordPhoto[];
  createdAt: string;
}
