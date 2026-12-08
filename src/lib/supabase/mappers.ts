import type {
  Appointment,
  AppointmentWithRelations,
  BlockedSlot,
  BusinessHourRule,
  Customer,
  GalleryItem,
  Media,
  Product,
  Service,
  Settings,
  SpecialHours,
  Testimonial,
} from "@/types";

type Row = Record<string, any>;

/** Postgres devolve `time` como "HH:mm:ss"; o app inteiro trabalha com "HH:mm". */
export function hhmm(time: string): string;
export function hhmm(time: string | null): string | null;
export function hhmm(time: string | null): string | null {
  return time ? time.slice(0, 5) : null;
}

/** Select de services com a URL da foto. Sem o join (ex.: dentro de um agendamento), imageUrl vem null. */
export const SERVICE_WITH_IMAGE = "*, image:media(url)";

/** Mesmo esquema para products. */
export const PRODUCT_WITH_IMAGE = "*, image:media(url)";

export function toService(r: Row): Service {
  return {
    id: r.id,
    name: r.name,
    slug: r.slug,
    description: r.description ?? "",
    durationMinutes: r.duration_minutes,
    priceCents: r.price_cents,
    isActive: r.is_active,
    displayOrder: r.display_order,
    imageId: r.image_id ?? null,
    imageUrl: r.image?.url ?? null,
    imagePosition: r.image_position ?? null,
    showOnHome: r.show_on_home ?? true,
    barcode: r.barcode ?? null,
    returnDays: r.return_days ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function toMedia(r: Row): Media {
  return {
    id: r.id,
    url: r.url,
    storagePath: r.storage_path,
    alt: r.alt,
    width: r.width,
    height: r.height,
    createdAt: r.created_at,
  };
}

export function toCustomer(r: Row): Customer {
  return {
    id: r.id,
    fullName: r.full_name,
    phone: r.phone,
    normalizedPhone: r.normalized_phone,
    phoneOwnerId: r.phone_owner_id ?? null,
    email: r.email,
    notes: r.notes,
    birthDate: r.birth_date ?? null,
    photoConsentAt: r.photo_consent_at ?? null,
    archivedAt: r.archived_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function toAppointment(r: Row): Appointment {
  return {
    id: r.id,
    customerId: r.customer_id,
    serviceId: r.service_id,
    date: r.appointment_date,
    startTime: hhmm(r.start_time),
    endTime: hhmm(r.end_time),
    status: r.status,
    customerNotes: r.customer_notes,
    adminNotes: r.admin_notes,
    priceCents: r.price_cents,
    discountCents: r.discount_cents ?? 0,
    professionalId: r.professional_id ?? null,
    messagesSent: r.messages_sent ?? {},
    customerPackageId: r.customer_package_id ?? null,
    packageOutcome: r.package_outcome ?? null,
    noShow: r.no_show ?? false,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    confirmedAt: r.confirmed_at,
    cancelledAt: r.cancelled_at,
  };
}

/** Select com os relacionamentos que AppointmentWithRelations precisa. */
export const APPOINTMENT_WITH_RELATIONS = "*, customer:customers(*), service:services(*)";

export function toAppointmentWithRelations(r: Row): AppointmentWithRelations {
  return { ...toAppointment(r), customer: toCustomer(r.customer), service: toService(r.service) };
}

export function toBusinessHour(r: Row): BusinessHourRule {
  return {
    id: r.id,
    weekday: r.weekday,
    startTime: hhmm(r.start_time),
    endTime: hhmm(r.end_time),
    isActive: r.is_active,
  };
}

/** Espera o select "*, special_hours_ranges(*)". */
export function toSpecialHours(r: Row): SpecialHours {
  const ranges = ((r.special_hours_ranges ?? []) as Row[])
    .map((range) => ({ startTime: hhmm(range.start_time), endTime: hhmm(range.end_time) }))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  return { id: r.id, date: r.special_date, isClosed: r.is_closed, reason: r.reason, ranges };
}

export function toBlockedSlot(r: Row): BlockedSlot {
  return {
    id: r.id,
    startDate: r.start_date,
    endDate: r.end_date,
    isFullDay: r.is_full_day,
    startTime: hhmm(r.start_time),
    endTime: hhmm(r.end_time),
    reason: r.reason,
    notes: r.notes,
    createdAt: r.created_at,
  };
}

export const DEFAULT_BIRTHDAY_TEMPLATE =
  "Oi, {nome}! Hoje é um dia especial e a Casa Herbert não podia deixar passar: feliz aniversário! Que seja um ano leve e cheio de cuidado com você. 🌿";
export const DEFAULT_REMINDER_TEMPLATE =
  "Oi, {nome}! Passando para lembrar do seu horário na Casa Herbert amanhã, {data}, às {horario} ({servico}). Se precisar remarcar, é só responder por aqui. 🌿";
export const DEFAULT_RETURN_DUE_TEMPLATE =
  "Oi, {nome}! Está chegando a hora do seu retorno de {servico} na Casa Herbert. Quer que a gente reserve um horário para continuar o seu acompanhamento? É só responder por aqui. 🌿";
export const DEFAULT_COMEBACK_TEMPLATE =
  "Oi, {nome}! Faz um tempinho que você não vem à Casa Herbert e sentimos sua falta. Quer marcar um horário para o seu acompanhamento? É só responder por aqui. 🌿";

export function toSettings(r: Row): Settings {
  const templates = r.message_templates ?? {};
  return {
    minAdvanceDays: r.min_advance_days,
    bufferMinutes: r.buffer_minutes,
    slotStepMinutes: r.slot_step_minutes,
    pendingExpiryHours: r.pending_expiry_hours,
    defaultDurationMinutes: r.default_duration_minutes,
    whatsappNumber: r.whatsapp_number,
    salonAddress: r.salon_address ?? "",
    salonTimezone: r.salon_timezone,
    instagramUrl: r.instagram_url ?? "",
    facebookUrl: r.facebook_url ?? "",
    announcementText: r.announcement_text ?? "",
    announcementLink: r.announcement_link ?? "",
    announcementUntil: r.announcement_until ?? "",
    messageTemplates: {
      confirmed: templates.confirmed ?? "",
      rejected: templates.rejected ?? "",
      cancelled: templates.cancelled ?? "",
      birthday: templates.birthday ?? DEFAULT_BIRTHDAY_TEMPLATE,
      comeback: templates.comeback ?? DEFAULT_COMEBACK_TEMPLATE,
      reminder: templates.reminder ?? DEFAULT_REMINDER_TEMPLATE,
      returnDue: templates.returnDue ?? DEFAULT_RETURN_DUE_TEMPLATE,
    },
  };
}

export function fromSettings(s: Partial<Settings>): Row {
  const row: Row = {};
  if (s.minAdvanceDays !== undefined) row.min_advance_days = s.minAdvanceDays;
  if (s.bufferMinutes !== undefined) row.buffer_minutes = s.bufferMinutes;
  if (s.slotStepMinutes !== undefined) row.slot_step_minutes = s.slotStepMinutes;
  if (s.pendingExpiryHours !== undefined) row.pending_expiry_hours = s.pendingExpiryHours;
  if (s.defaultDurationMinutes !== undefined) row.default_duration_minutes = s.defaultDurationMinutes;
  if (s.whatsappNumber !== undefined) row.whatsapp_number = s.whatsappNumber;
  if (s.salonAddress !== undefined) row.salon_address = s.salonAddress;
  if (s.salonTimezone !== undefined) row.salon_timezone = s.salonTimezone;
  if (s.instagramUrl !== undefined) row.instagram_url = s.instagramUrl || null;
  if (s.facebookUrl !== undefined) row.facebook_url = s.facebookUrl || null;
  if (s.announcementText !== undefined) row.announcement_text = s.announcementText || null;
  if (s.announcementLink !== undefined) row.announcement_link = s.announcementLink || null;
  if (s.announcementUntil !== undefined) row.announcement_until = s.announcementUntil || null;
  if (s.messageTemplates !== undefined) row.message_templates = s.messageTemplates;
  return row;
}

export function toTestimonial(r: Row): Testimonial {
  return {
    id: r.id,
    customerName: r.customer_name,
    rating: r.rating,
    content: r.content,
    isPublished: r.is_published,
    displayOrder: r.display_order,
    createdAt: r.created_at,
  };
}

export const GALLERY_WITH_IMAGE = "*, media(url)";

export function toGalleryItem(r: Row): GalleryItem {
  return {
    id: r.id,
    caption: r.caption,
    category: r.category ?? "",
    mediaId: r.media_id ?? null,
    imageUrl: r.media?.url ?? null,
    isPublished: r.is_published,
    displayOrder: r.display_order,
    createdAt: r.created_at,
  };
}

export function toProduct(r: Row): Product {
  return {
    id: r.id,
    name: r.name,
    priceCents: r.price_cents,
    stockQuantity: r.stock_quantity,
    isActive: r.is_active,
    description: r.description ?? "",
    imageId: r.image_id ?? null,
    imageUrl: r.image?.url ?? null,
    imagePosition: r.image_position ?? null,
    showOnSite: r.show_on_site ?? false,
    barcode: r.barcode ?? null,
    costCents: r.cost_cents ?? null,
    minStock: r.min_stock ?? null,
    brandId: r.brand_id ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
