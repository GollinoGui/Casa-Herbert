import { isDemoMode } from "@/lib/demo/mode";
import { toWhatsAppDigits } from "@/lib/utils/phone";

/**
 * Envio pelo WAHA (WhatsApp HTTP API, https://waha.devlike.pro), hospedado pelo
 * próprio salão: sem custo por mensagem. Só roda no servidor — a chave do WAHA
 * nunca vai para o navegador.
 *
 * Sem WAHA_URL/WAHA_API_KEY o painel continua como antes, abrindo o wa.me.
 * No modo demonstração nenhuma mensagem sai (os telefones do seed são inventados):
 * o envio só aparece no log. A conexão (status, QR, ligar, desconectar) usa o WAHA de verdade
 * quando ele está configurado, para dar para conectar o celular antes do banco.
 *
 * O worker roda com `global_fetch_strictly_public` (wrangler.jsonc): o WAHA
 * precisa estar num endereço público (HTTPS), não em localhost/IP interno.
 */

export type WahaSessionStatus = "STOPPED" | "STARTING" | "SCAN_QR_CODE" | "WORKING" | "FAILED";

export interface WahaConnection {
  configured: boolean;
  /** UNREACHABLE = o WAHA não respondeu (fora do ar, endereço ou chave errados). */
  status: WahaSessionStatus | "UNREACHABLE" | null;
  /** Número conectado, só dígitos (com 55). */
  phone: string | null;
  name: string | null;
}

export type WahaSendError = "not_configured" | "not_connected" | "not_on_whatsapp" | "failed";
export type WahaSendResult = { ok: true; messageId: string | null } | { ok: false; error: WahaSendError };

const TIMEOUT_MS = 10_000;

function config() {
  const url = process.env.WAHA_URL?.trim().replace(/\/+$/, "");
  const apiKey = process.env.WAHA_API_KEY?.trim();
  if (!url || !apiKey) return null;
  return { url, apiKey, session: process.env.WAHA_SESSION?.trim() || "default" };
}

export function isWahaConfigured(): boolean {
  return isDemoMode() || config() !== null;
}

class WahaHttpError extends Error {
  constructor(
    readonly status: number,
    body: string
  ) {
    super(`WAHA respondeu ${status}: ${body.slice(0, 300)}`);
  }
}

async function waha<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown } = {}): Promise<T> {
  const c = config();
  if (!c) throw new Error("WAHA não configurado.");
  const res = await fetch(`${c.url}${path}`, {
    method: init.method ?? "GET",
    headers: {
      "X-Api-Key": c.apiKey,
      Accept: "application/json",
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new WahaHttpError(res.status, await res.text().catch(() => ""));
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

const session = () => encodeURIComponent(config()?.session ?? "default");

function digitsOf(id: string | undefined): string | null {
  const digits = id?.split("@")[0]?.replace(/\D/g, "");
  return digits || null;
}

export async function getWahaConnection(): Promise<WahaConnection> {
  if (!config()) {
    return isDemoMode()
      ? { configured: true, status: "WORKING", phone: "5516999990000", name: "Casa Herbert (demo)" }
      : { configured: false, status: null, phone: null, name: null };
  }
  try {
    const data = await waha<{ status: WahaSessionStatus; me?: { id?: string; pushName?: string } | null }>(
      `/api/sessions/${session()}`
    );
    return { configured: true, status: data.status, phone: digitsOf(data.me?.id), name: data.me?.pushName ?? null };
  } catch (error) {
    // Sessão que ainda não existe no WAHA = parada; o botão "Ligar" cria e inicia.
    if (error instanceof WahaHttpError && error.status === 404) {
      return { configured: true, status: "STOPPED", phone: null, name: null };
    }
    console.error("[waha] status:", error instanceof Error ? error.message : error);
    return { configured: true, status: "UNREACHABLE", phone: null, name: null };
  }
}

/** QR para conectar o celular do salão, como data URL; null se a sessão não está esperando leitura. */
export async function getWahaQrCode(): Promise<string | null> {
  if (!config()) return null;
  try {
    const qr = await waha<{ mimetype: string; data: string }>(`/api/${session()}/auth/qr?format=image`);
    return qr?.data ? `data:${qr.mimetype || "image/png"};base64,${qr.data}` : null;
  } catch (error) {
    console.error("[waha] qr:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Inicia a sessão; se ela ainda não existe no WAHA, cria. */
export async function startWahaSession(): Promise<void> {
  if (!config()) return;
  try {
    await waha(`/api/sessions/${session()}/start`, { method: "POST" });
  } catch (error) {
    if (!(error instanceof WahaHttpError && error.status === 404)) throw error;
    await waha(`/api/sessions`, { method: "POST", body: { name: config()!.session, start: true } });
  }
}

/**
 * Desconecta o número atual (o aparelho some de "Aparelhos conectados" no celular).
 * O WAHA reinicia a sessão sozinho e volta a pedir QR, para conectar outro número.
 */
export async function logoutWahaSession(): Promise<void> {
  if (!config()) return;
  try {
    await waha(`/api/sessions/${session()}/logout`, { method: "POST" });
  } catch (error) {
    if (!(error instanceof WahaHttpError && error.status === 404)) throw error;
    // Versões antigas do WAHA: logout por nome, que também apaga a sessão; "Ligar" recria.
    await waha(`/api/sessions/logout`, { method: "POST", body: { name: config()!.session } });
  }
}

/**
 * chatId que o WhatsApp usa para o número. Perguntar ao WAHA resolve o nono
 * dígito: contas antigas do Brasil às vezes estão registradas sem ele.
 */
async function resolveChatId(phone: string): Promise<string | null> {
  const digits = toWhatsAppDigits(phone);
  const data = await waha<{ numberExists: boolean; chatId?: string }>(
    `/api/contacts/check-exists?phone=${digits}&session=${session()}`
  );
  return data.numberExists ? (data.chatId ?? `${digits}@c.us`) : null;
}

/** Manda um texto para o telefone do cliente pelo WhatsApp conectado ao WAHA. */
export async function sendWahaText(phone: string, text: string): Promise<WahaSendResult> {
  // No demo, só sai de verdade para o número de teste (WAHA_TEST_PHONE): os do seed podem ser de alguém.
  const testPhone = process.env.WAHA_TEST_PHONE?.trim();
  if (isDemoMode() && !(testPhone && config() && toWhatsAppDigits(testPhone) === toWhatsAppDigits(phone))) {
    console.log(`[waha demo] para ${toWhatsAppDigits(phone)}:\n${text}`);
    return { ok: true, messageId: null };
  }
  if (!config()) return { ok: false, error: "not_configured" };

  try {
    const chatId = await resolveChatId(phone);
    if (!chatId) return { ok: false, error: "not_on_whatsapp" };
    const sent = await waha<{ id?: string | { _serialized?: string } } | null>(`/api/sendText`, {
      method: "POST",
      body: { session: config()!.session, chatId, text },
    });
    const id = typeof sent?.id === "string" ? sent.id : (sent?.id?._serialized ?? null);
    return { ok: true, messageId: id };
  } catch (error) {
    console.error("[waha] envio:", error instanceof Error ? error.message : error);
    // Sessão desconectada costuma voltar 4xx/5xx; o status diz se é isso ou outra falha.
    const { status } = await getWahaConnection();
    return { ok: false, error: status === "WORKING" ? "failed" : "not_connected" };
  }
}

export const WAHA_SEND_ERROR_LABELS: Record<WahaSendError, string> = {
  not_configured: "O envio direto pelo WhatsApp não está configurado.",
  not_connected: "O WhatsApp do salão está desconectado. Conecte em Configurações > Mensagens.",
  not_on_whatsapp: "Este telefone não tem WhatsApp.",
  failed: "O WhatsApp não aceitou a mensagem. Tente de novo.",
};
