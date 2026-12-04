import { z } from "zod";

/** Compartilhado entre o form do wizard (client) e a validação de criação (mock/server). */
export const bookingRequestSchema = z.object({
  serviceId: z.string().min(1, "Selecione um serviço."),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "Horário inválido."),
  customerName: z
    .string()
    .trim()
    .min(3, "Informe seu nome completo.")
    .max(120, "Nome muito longo."),
  customerPhone: z
    .string()
    .trim()
    .refine((v) => v.replace(/\D/g, "").length >= 10, "Informe um WhatsApp válido com DDD.")
    .refine((v) => v.replace(/\D/g, "").length <= 13, "Telefone inválido."),
  customerEmail: z.union([z.string().trim().email("E-mail inválido."), z.literal("")]).optional(),
  notes: z.string().trim().max(500, "Observação muito longa.").optional(),
});

export type BookingRequestInput = z.infer<typeof bookingRequestSchema>;

export const blockSlotSchema = z
  .object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    isFullDay: z.boolean(),
    startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    reason: z.enum(["lunch", "personal", "vacation", "holiday", "training", "maintenance", "other"]),
    notes: z.string().trim().max(300).optional(),
  })
  .refine((v) => v.endDate >= v.startDate, {
    message: "Data final deve ser igual ou depois da inicial.",
    path: ["endDate"],
  })
  .refine((v) => v.isFullDay || v.startDate === v.endDate, {
    message: "Bloqueio parcial só pode ser em um único dia.",
    path: ["isFullDay"],
  })
  .refine((v) => v.isFullDay || (!!v.startTime && !!v.endTime && v.endTime > v.startTime), {
    message: "Informe horário inicial e final válidos.",
    path: ["startTime"],
  });

export const serviceFormSchema = z.object({
  name: z.string().trim().min(2, "Nome obrigatório."),
  description: z.string().trim().min(5, "Descrição obrigatória."),
  durationMinutes: z.coerce
    .number()
    .int()
    .positive()
    .refine((v) => v % 5 === 0, "Duração deve ser múltiplo de 5 minutos."),
  priceCents: z.coerce.number().int().nonnegative().optional().nullable(),
  isActive: z.boolean().default(true),
  imageId: z.string().nullable(),
  imagePosition: z.enum(["center", "top", "bottom"]).nullable(),
  showOnHome: z.boolean(),
  barcode: z.string().trim().max(64, "Código muito longo."),
  // Campo vazio chega como "" (input numérico): vira null = sem retorno.
  returnDays: z.preprocess(
    (v) => (v === "" || v === null || v === undefined || Number.isNaN(v) ? null : Number(v)),
    z.number().int("Use dias inteiros.").min(1, "Mínimo de 1 dia.").max(730, "Máximo de 730 dias.").nullable()
  ),
});

export const customerFormSchema = z.object({
  fullName: z.string().trim().min(3, "Informe o nome completo.").max(120, "Nome muito longo."),
  phone: z
    .string()
    .trim()
    .refine((v) => v.replace(/\D/g, "").length >= 10, "Informe um WhatsApp válido com DDD.")
    .refine((v) => v.replace(/\D/g, "").length <= 13, "Telefone inválido."),
  email: z.union([z.string().trim().email("E-mail inválido."), z.literal("")]),
  /** "" = sem aniversário. Ano 1900 = só dia e mês. */
  birthDate: z
    .union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data de aniversário inválida.")])
    .refine((v) => {
      if (!v) return true;
      const [y, m, d] = v.split("-").map(Number);
      const date = new Date(Date.UTC(y, m - 1, d));
      return date.getUTCMonth() === m - 1 && date.getUTCDate() === d && y >= 1900 && y <= new Date().getUTCFullYear();
    }, "Data de aniversário inválida.")
    .default(""),
});

export const adminAppointmentFormSchema = z
  .object({
    customerMode: z.enum(["existing", "new"]),
    customerId: z.string().optional(),
    newCustomerName: z.string().trim().optional(),
    newCustomerPhone: z.string().trim().optional(),
    newCustomerEmail: z.string().trim().optional(),
    serviceId: z.string().min(1, "Escolha o serviço: clique no campo, digite o começo do nome e clique nele."),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Escolha a data no calendário."),
    startTime: z.string().regex(/^\d{2}:\d{2}$/, "Digite o horário (ex.: 14:30) ou clique num dos horários livres."),
    priceCents: z.coerce.number().int().nonnegative("Preço inválido.").optional().nullable(),
    adminNotes: z.string().trim().max(500, "Observação muito longa.").optional(),
    status: z.enum(["CONFIRMED", "PENDING"]),
  })
  .refine((v) => v.customerMode !== "existing" || !!v.customerId, {
    message: "Escolha o cliente: digite o nome ou o telefone e clique nele na lista.",
    path: ["customerId"],
  })
  .refine((v) => v.customerMode !== "new" || (v.newCustomerName?.trim().length ?? 0) >= 3, {
    message: "Digite o nome completo do cliente (nome e sobrenome).",
    path: ["newCustomerName"],
  })
  .refine((v) => v.customerMode !== "new" || (v.newCustomerPhone ?? "").replace(/\D/g, "").length >= 10, {
    message: "Digite o WhatsApp com DDD, por exemplo (16) 99999-9999.",
    path: ["newCustomerPhone"],
  });

export const productFormSchema = z.object({
  name: z.string().trim().min(2, "Nome obrigatório."),
  priceCents: z.coerce.number().int().nonnegative("Preço inválido."),
  stockQuantity: z.coerce.number().int().nonnegative("Quantidade inválida."),
  isActive: z.boolean().default(true),
  description: z.string().trim().max(400, "Use no máximo 400 caracteres."),
  imageId: z.string().nullable(),
  imagePosition: z.enum(["center", "top", "bottom"]).nullable(),
  showOnSite: z.boolean(),
});

/** Vazio (o site esconde o link) ou o endereço completo do perfil naquela rede. */
function socialUrl(domain: string) {
  return z
    .string()
    .trim()
    .refine((v) => {
      if (v === "") return true;
      try {
        const url = new URL(v);
        return url.protocol === "https:" && url.hostname.replace(/^www\./, "") === domain && url.pathname.length > 1;
      } catch {
        return false;
      }
    }, `Cole o endereço completo do perfil, começando com https://${domain}/`);
}

export const settingsFormSchema = z.object({
  minAdvanceDays: z.coerce.number().int().min(0),
  bufferMinutes: z.coerce.number().int().min(0),
  slotStepMinutes: z.coerce.number().int().positive(),
  pendingExpiryHours: z.coerce.number().int().positive(),
  defaultDurationMinutes: z.coerce.number().int().positive(),
  whatsappNumber: z.string().trim().min(10),
  salonAddress: z.string().trim().min(5),
  instagramUrl: socialUrl("instagram.com"),
  facebookUrl: socialUrl("facebook.com"),
});

/** Link da faixa de aviso: caminho do próprio site ("/agendar") ou endereço https completo. */
export function isSafeAnnouncementLink(value: string): boolean {
  if (value.startsWith("/")) return !value.startsWith("//");
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export const announcementFormSchema = z.object({
  announcementText: z.string().trim().max(140, "Use no máximo 140 caracteres — a faixa é de uma linha."),
  announcementLink: z
    .string()
    .trim()
    .refine((v) => v === "" || isSafeAnnouncementLink(v), "Use um caminho do site (ex.: /agendar) ou um endereço https://"),
  announcementUntil: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."), z.literal("")]),
});
