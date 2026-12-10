"use client";

import { reportFailure } from "@/lib/panel/problems";
import { useCallback, useEffect, useState } from "react";
import { Loader2, LogOut, Power, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import {
  getWhatsAppConnectionAction,
  logoutWhatsAppSessionAction,
  startWhatsAppSessionAction,
  type WhatsAppConnectionView,
} from "@/lib/actions/admin/whatsapp";
import { formatPhoneDisplay } from "@/lib/utils/phone";
import { cn } from "@/lib/utils/cn";

const STATUS: Record<NonNullable<WhatsAppConnectionView["status"]>, { label: string; tone: "ok" | "wait" | "off" }> = {
  WORKING: { label: "Conectado", tone: "ok" },
  SCAN_QR_CODE: { label: "Esperando leitura do QR", tone: "wait" },
  STARTING: { label: "Ligando…", tone: "wait" },
  STOPPED: { label: "Desligado", tone: "off" },
  FAILED: { label: "Caiu — ligue de novo", tone: "off" },
  UNREACHABLE: { label: "Servidor do WhatsApp fora do ar", tone: "off" },
};

/** Enquanto espera o QR ou está ligando, confere de novo a cada poucos segundos (o QR do WhatsApp troca sozinho). */
const POLL_MS = 5000;

export function WhatsAppConnectionCard({ configured }: { configured: boolean }) {
  const [view, setView] = useState<WhatsAppConnectionView | null>(null);
  const [loading, setLoading] = useState(configured);
  const [starting, setStarting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setView(await getWhatsAppConnectionAction());
    } catch {
      setError("Não foi possível consultar o WhatsApp agora.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (configured) void refresh();
  }, [configured, refresh]);

  const waiting = view?.status === "SCAN_QR_CODE" || view?.status === "STARTING";
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(id);
  }, [waiting, refresh]);

  async function start() {
    setStarting(true);
    try {
      setError("");
      const result = await startWhatsAppSessionAction();
      if (!result.ok) setError(result.error);
      await refresh();
    } catch (err) {
      void reportFailure(err);
    } finally {
      setStarting(false);
    }
  }

  async function logout() {
    if (
      !window.confirm(
        "Desconectar o WhatsApp do salão? As mensagens voltam a abrir o aplicativo até outro número ser conectado pelo QR."
      )
    )
      return;
    setLoggingOut(true);
    try {
      setError("");
      const result = await logoutWhatsAppSessionAction();
      if (!result.ok) setError(result.error);
      await refresh();
    } catch (err) {
      void reportFailure(err);
    } finally {
      setLoggingOut(false);
    }
  }

  const status = view?.status ? STATUS[view.status] : null;

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="mb-1 font-serif text-xl text-brand-forest">WhatsApp do salão</h2>
          <p className="text-sm text-brand-graphite/70">
            {configured
              ? "Com o WhatsApp conectado, o “Enviar” das mensagens do Início manda direto, sem abrir o aplicativo."
              : "O envio direto ainda não foi configurado: o “Enviar” abre o WhatsApp com a mensagem pronta."}
          </p>
        </div>
        {configured ? (
          <Button variant="ghost" onClick={() => void refresh()} disabled={loading} className="min-h-11 shrink-0">
            <RefreshCw size={15} className={cn(loading && "animate-spin")} aria-hidden="true" />
            Atualizar
          </Button>
        ) : null}
      </div>

      {configured ? (
        <div className="mt-5 space-y-4" aria-live="polite">
          {!view && loading ? (
            <p className="flex items-center gap-2 text-sm text-brand-graphite/70">
              <Loader2 size={15} className="animate-spin" aria-hidden="true" /> Consultando…
            </p>
          ) : status ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span
                className={cn(
                  "inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium",
                  status.tone === "ok" && "bg-brand-sage/20 text-brand-moss",
                  status.tone === "wait" && "bg-brand-gold/20 text-brand-graphite",
                  status.tone === "off" && "bg-red-50 text-red-700"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-2 w-2 rounded-full",
                    status.tone === "ok" && "bg-brand-moss",
                    status.tone === "wait" && "bg-brand-gold",
                    status.tone === "off" && "bg-red-600"
                  )}
                />
                {status.label}
              </span>
              {view?.status === "WORKING" && view.phone ? (
                <span className="text-sm text-brand-graphite/70">
                  {view.name ? `${view.name} · ` : ""}
                  {formatPhoneDisplay(view.phone)}
                </span>
              ) : null}
            </div>
          ) : null}

          {view?.status === "SCAN_QR_CODE" ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              {view.qr ? (
                // eslint-disable-next-line @next/next/no-img-element -- data URL do WAHA, não passa pelo otimizador
                <img
                  src={view.qr}
                  alt="QR code para conectar o WhatsApp do salão"
                  width={220}
                  height={220}
                  className="h-[220px] w-[220px] rounded-xl border border-brand-beige bg-snow p-2"
                />
              ) : (
                <p className="text-sm text-brand-graphite/70">Gerando o QR…</p>
              )}
              <ol className="list-decimal space-y-1 pl-5 text-sm text-brand-graphite/70">
                <li>No celular do salão, abra o WhatsApp.</li>
                <li>
                  Toque em <strong>Configurações</strong> (ou nos três pontinhos) e em <strong>Aparelhos conectados</strong>.
                </li>
                <li>
                  Toque em <strong>Conectar um aparelho</strong> e aponte para este código.
                </li>
              </ol>
            </div>
          ) : null}

          {view?.status === "STOPPED" || view?.status === "FAILED" ? (
            <Button onClick={start} disabled={starting} className="min-h-11">
              {starting ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Power size={15} aria-hidden="true" />}
              Ligar o WhatsApp
            </Button>
          ) : null}

          {view?.status === "WORKING" ? (
            <div className="space-y-2">
              <Button variant="secondary" onClick={logout} disabled={loggingOut} className="min-h-11">
                {loggingOut ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <LogOut size={15} aria-hidden="true" />}
                Desconectar este número
              </Button>
              <p className="text-sm text-brand-graphite/70">Para trocar de número: desconecte e leia o QR novo com o outro celular.</p>
            </div>
          ) : null}

          {view?.status === "UNREACHABLE" ? (
            <p className="text-sm text-brand-graphite/70">
              Confira se o servidor do WAHA está ligado e se o endereço e a chave estão certos. Enquanto isso, o “Enviar” mostra a
              opção de abrir o WhatsApp.
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
