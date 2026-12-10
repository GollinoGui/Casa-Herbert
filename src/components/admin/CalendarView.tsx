"use client";

import { serviceWithSession } from "@/lib/utils/package-session";
import { useCallback, useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin, { type DateClickArg } from "@fullcalendar/interaction";
import ptBrLocale from "@fullcalendar/core/locales/pt-br";
import type { EventClickArg, EventDropArg } from "@fullcalendar/core";
import { Ban, Plus, Trash2 } from "lucide-react";
import { listAppointmentsAction, adminRescheduleAppointmentAction } from "@/lib/actions/admin/appointments";
import { deleteBlockedSlotAction, listBlockedSlotsAction } from "@/lib/actions/admin/blocked-slots";
import { BlockFormModal, type BlockFormInitial } from "@/components/admin/BlockedSlotsManager";
import { Modal } from "@/components/ui/Modal";
import { AppointmentDetailModal } from "@/components/admin/AppointmentDetailModal";
import { NewAppointmentModal } from "@/components/admin/NewAppointmentModal";
import { Button } from "@/components/ui/Button";
import { BLOCK_REASON_LABELS, STATUS_LABELS } from "@/lib/booking/constants";
import { addDaysToDateStr, addMinutesToTime, formatDateOnly, formatShortDatePtBR, formatTimeOnly, todayDateStr } from "@/lib/utils/date-format";
import type { AppointmentStatus, AppointmentWithRelations, BlockedSlot } from "@/types";
import type { AgendaGrid } from "@/lib/panel/preferences";
import { useDevicePrefs, useDevicePrefsReady } from "@/lib/panel/device";

const EDITABLE_STATUSES: AppointmentStatus[] = ["PENDING", "CONFIRMED"];

const STATUS_BG: Record<AppointmentStatus, string> = {
  PENDING: "#CBB89A",
  CONFIRMED: "#EF8523",
  REJECTED: "#DC2626",
  CANCELLED: "#8A8A8A",
  COMPLETED: "#7FA383",
};

/** Bloqueio (almoço, ausência): cor fora da paleta de status, para não parecer atendimento. */
const BLOCK_BG = "#B7A9D6";
const BLOCK_PREFIX = "bloqueio:";

function blockTitle(b: BlockedSlot) {
  const reason = BLOCK_REASON_LABELS[b.reason] ?? "Bloqueado";
  return b.notes ? `${reason} — ${b.notes}` : reason;
}

const MOBILE_QUERY = "(max-width: 640px)";

const DEFAULT_GRID: AgendaGrid = { slotMinutes: 30, slotMinTime: "07:00:00", slotMaxTime: "21:00:00" };

function slotDuration(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00`;
}

/** `grid` vem das Configurações do salão; a visão inicial (dia/semana/mês) é escolha deste aparelho. */
export function CalendarView({ grid = DEFAULT_GRID }: { grid?: AgendaGrid }) {
  const { agendaView } = useDevicePrefs();
  const prefsReady = useDevicePrefsReady();
  const [appointments, setAppointments] = useState<AppointmentWithRelations[]>([]);
  const [blocks, setBlocks] = useState<BlockedSlot[]>([]);
  const [blockForm, setBlockForm] = useState<BlockFormInitial | null>(null);
  const [blockFormOpen, setBlockFormOpen] = useState(false);
  const [blockConflicts, setBlockConflicts] = useState<AppointmentWithRelations[]>([]);
  const [viewingBlock, setViewingBlock] = useState<BlockedSlot | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [newPrefill, setNewPrefill] = useState<{ date?: string; startTime?: string }>({});
  const [dragError, setDragError] = useState<string | null>(null);
  const calendarRef = useRef<FullCalendar | null>(null);
  const swipeStart = useRef<{ x: number; y: number; t: number } | null>(null);
  const [slide, setSlide] = useState<{ dir: "prox" | "ant"; key: number } | null>(null);

  // Só o período na tela: a lista inteira cresceria sem parar.
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const requestId = useRef(0);

  const load = useCallback(() => {
    if (range) {
      const request = ++requestId.current;
      listAppointmentsAction({ dateFrom: range.from, dateTo: range.to }).then((list) => {
        // Trocou de semana antes de responder: só a resposta mais nova vale.
        if (request === requestId.current) setAppointments(list);
      });
    }
    listBlockedSlotsAction().then(setBlocks, (err) => console.error("Agenda: falha ao carregar bloqueios", err));
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!prefsReady) return;
    const api = () => calendarRef.current?.getApi();
    if (agendaView !== "auto") {
      api()?.changeView(agendaView);
      return;
    }
    const mql = window.matchMedia(MOBILE_QUERY);
    const applyView = (isMobile: boolean) => api()?.changeView(isMobile ? "timeGridDay" : "timeGridWeek");
    applyView(mql.matches);
    const onChange = (e: MediaQueryListEvent) => applyView(e.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [agendaView, prefsReady]);

  const events = [
    ...appointments.map((a) => ({
      id: a.id,
      title: `${serviceWithSession(a)} — ${a.customer.fullName}`,
      start: `${a.date}T${a.startTime}:00`,
      end: `${a.date}T${a.endTime}:00`,
      backgroundColor: STATUS_BG[a.status],
      borderColor: STATUS_BG[a.status],
      startEditable: EDITABLE_STATUSES.includes(a.status),
    })),
    // Dia inteiro vira fundo (a grade não tem linha de "dia todo"); parte do dia vira um bloco clicável.
    ...blocks.map((b) =>
      b.isFullDay
        ? {
            id: `${BLOCK_PREFIX}${b.id}`,
            title: blockTitle(b),
            start: b.startDate,
            end: addDaysToDateStr(b.endDate, 1),
            allDay: true,
            display: "background",
            backgroundColor: BLOCK_BG,
          }
        : {
            id: `${BLOCK_PREFIX}${b.id}`,
            title: blockTitle(b),
            start: `${b.startDate}T${b.startTime}:00`,
            end: `${b.startDate}T${b.endTime}:00`,
            backgroundColor: BLOCK_BG,
            borderColor: BLOCK_BG,
            classNames: ["evento-bloqueio"],
            startEditable: false,
          }
    ),
  ];

  function openBlockForm(date?: string, startTime?: string) {
    const day = date || todayDateStr();
    const start = startTime || "12:00";
    setBlockForm({ date: day, startTime: start, endTime: addMinutesToTime(start, 60) });
    setBlockFormOpen(true);
  }

  async function removeBlock(block: BlockedSlot) {
    if (!confirm(`Remover o bloqueio "${blockTitle(block)}"? O horário volta a ficar livre.`)) return;
    await deleteBlockedSlotAction(block.id);
    setViewingBlock(null);
    load();
  }

  // Arrastar para o lado troca de dia/semana. Gesto curto e mais horizontal que vertical,
  // para não confundir com a rolagem nem com o arrastar de um evento (toque longo no FullCalendar).
  function onTouchStart(e: ReactTouchEvent) {
    const t = e.touches[0];
    swipeStart.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
  }

  function onTouchEnd(e: ReactTouchEvent) {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || (e.target as Element).closest(".fc-event-dragging, .fc-event-resizing")) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6 || Date.now() - start.t > 650) return;
    const api = calendarRef.current?.getApi();
    if (!api) return;
    if (dx < 0) api.next();
    else api.prev();
    setSlide({ dir: dx < 0 ? "prox" : "ant", key: Date.now() });
  }

  function openNewAppointment(date?: string, startTime?: string) {
    setNewPrefill({ date, startTime });
    setNewOpen(true);
  }

  async function handleEventDrop(info: EventDropArg) {
    setDragError(null);
    const date = formatDateOnly(info.event.start!);
    const startTime = formatTimeOnly(info.event.start!);
    const result = await adminRescheduleAppointmentAction(info.event.id, date, startTime);
    if (!result.ok) {
      info.revert();
      setDragError(
        result.error === "SLOT_NO_LONGER_AVAILABLE"
          ? `${result.message ?? "Esse horário não está disponível."} O agendamento foi mantido no horário original.`
          : result.error
      );
      return;
    }
    load();
  }

  return (
    <div
      className={`rounded-[22px] border border-brand-beige bg-white p-4 shadow-softer sm:p-6 ${slide ? `agenda-vai-${slide.dir}` : ""}`}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onAnimationEnd={(e) => {
        if (e.animationName.startsWith("agenda-entra")) setSlide(null);
      }}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-brand-graphite/70">
          {(Object.keys(STATUS_BG) as AppointmentStatus[]).map((status) => (
            <span key={status} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: STATUS_BG[status] }} />
              {STATUS_LABELS[status]}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: BLOCK_BG }} />
            Bloqueado (almoço, ausência)
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" className="!px-4 !py-2 text-xs" onClick={() => openBlockForm()}>
            <Ban size={14} /> Bloquear horário
          </Button>
          <Button className="!px-4 !py-2 text-xs" onClick={() => openNewAppointment()}>
            <Plus size={14} /> Novo agendamento
          </Button>
        </div>
      </div>
      {blockConflicts.length > 0 ? (
        <div role="alert" className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">O bloqueio foi salvo, mas {blockConflicts.length} agendamento(s) caem dentro dele:</p>
          <ul className="mt-1 list-disc pl-5">
            {blockConflicts.map((a) => (
              <li key={a.id}>
                {a.customer.fullName} — {formatShortDatePtBR(a.date)} às {a.startTime}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs">Nada foi cancelado. Remarque ou avise os clientes.</p>
          <button type="button" className="mt-1 text-xs font-medium underline" onClick={() => setBlockConflicts([])}>
            Entendi
          </button>
        </div>
      ) : null}
      {dragError ? <p className="mb-3 text-sm text-red-600">{dragError}</p> : null}
      <p className="mb-2 text-xs text-brand-graphite/70 sm:hidden">Arraste para o lado para ver o dia anterior ou o próximo.</p>
      <FullCalendar
        ref={calendarRef}
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
        initialView="timeGridWeek"
        headerToolbar={{
          left: "prev,next today",
          center: "title",
          right: "dayGridMonth,timeGridWeek,timeGridDay",
        }}
        locale={ptBrLocale}
        height="auto"
        slotMinTime={grid.slotMinTime}
        slotMaxTime={grid.slotMaxTime}
        slotDuration={slotDuration(grid.slotMinutes)}
        snapDuration={slotDuration(Math.min(grid.slotMinutes, 30))}
        allDaySlot={false}
        events={events}
        datesSet={(info) => {
          const from = formatDateOnly(info.start);
          const to = formatDateOnly(info.end);
          setRange((prev) => (prev?.from === from && prev.to === to ? prev : { from, to }));
        }}
        eventStartEditable
        eventTextColor="#19241D"
        eventDurationEditable={false}
        eventDrop={handleEventDrop}
        dateClick={(info: DateClickArg) => {
          const date = formatDateOnly(info.date);
          const time = formatTimeOnly(info.date);
          // Bloqueio de dia inteiro é evento de fundo: o clique cai no dia, não no evento.
          const block = blocks.find(
            (b) =>
              date >= b.startDate &&
              date <= b.endDate &&
              (b.isFullDay || (!info.allDay && time >= (b.startTime ?? "") && time < (b.endTime ?? "")))
          );
          if (block) {
            setViewingBlock(block);
            return;
          }
          openNewAppointment(date, time);
        }}
        eventClick={(info: EventClickArg) => {
          if (info.event.id.startsWith(BLOCK_PREFIX)) {
            setViewingBlock(blocks.find((b) => `${BLOCK_PREFIX}${b.id}` === info.event.id) ?? null);
            return;
          }
          setSelectedId(info.event.id);
          setOpen(true);
        }}
      />
      <AppointmentDetailModal
        appointmentId={selectedId}
        open={open}
        onClose={() => setOpen(false)}
        onMutated={load}
      />
      <NewAppointmentModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        initialDate={newPrefill.date}
        initialStartTime={newPrefill.startTime}
        onBlockInstead={(date, startTime) => {
          setNewOpen(false);
          openBlockForm(date, startTime);
        }}
        onCreated={() => {
          setNewOpen(false);
          load();
        }}
      />
      <BlockFormModal
        open={blockFormOpen}
        initial={blockForm}
        onClose={() => setBlockFormOpen(false)}
        onSaved={(conflicts) => {
          setBlockFormOpen(false);
          setBlockConflicts(conflicts);
          load();
        }}
      />
      <Modal open={!!viewingBlock} onClose={() => setViewingBlock(null)} title="Horário bloqueado" widthClassName="max-w-md">
        {viewingBlock ? (
          <div className="space-y-4 text-sm text-brand-graphite">
            <div className="rounded-xl p-3" style={{ backgroundColor: `${BLOCK_BG}33` }}>
              <p className="font-medium">{BLOCK_REASON_LABELS[viewingBlock.reason] ?? "Bloqueado"}</p>
              <p className="mt-0.5 text-brand-graphite/70">
                {viewingBlock.startDate === viewingBlock.endDate
                  ? formatShortDatePtBR(viewingBlock.startDate)
                  : `${formatShortDatePtBR(viewingBlock.startDate)} a ${formatShortDatePtBR(viewingBlock.endDate)}`}
                {viewingBlock.isFullDay ? " · dia inteiro" : ` · ${viewingBlock.startTime} às ${viewingBlock.endTime}`}
              </p>
              {viewingBlock.notes ? <p className="mt-2 whitespace-pre-line">{viewingBlock.notes}</p> : null}
            </div>
            <p className="text-brand-graphite/70">Ninguém consegue agendar nesse horário, nem pelo site.</p>
            <div className="flex justify-end gap-3">
              <Button variant="ghost" onClick={() => setViewingBlock(null)}>
                Fechar
              </Button>
              <Button variant="secondary" onClick={() => removeBlock(viewingBlock)}>
                <Trash2 size={14} /> Remover bloqueio
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
