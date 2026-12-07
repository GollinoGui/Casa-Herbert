"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, ChevronRight, Search } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { usePanelUser } from "@/components/admin/PanelUserProvider";
import { matchesSearch } from "@/lib/utils/search";
import { cn } from "@/lib/utils/cn";
import { goLabel, OPEN_HELP_EVENT, runTask, TASK_MOMENTS, taskById, tasksFor, type PanelTask, type TaskMoment } from "@/lib/panel/tasks";

/** "**negrito**" dos passos vira <strong>. */
export function StepText({ text }: { text: string }) {
  return (
    <>
      {text.split("**").map((part, i) =>
        i % 2 ? (
          <strong key={i} className="font-semibold text-brand-graphite">
            {part}
          </strong>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        )
      )}
    </>
  );
}

/**
 * Central "Como faço?": as tarefas do dia a dia por momento, cada uma com o
 * passo a passo e o botão que já leva lá. Abre pelo botão do topo, pelo menu do
 * celular, pelos guias das páginas e pelo Início (openHelp()).
 */
export function HelpCenter() {
  const { role } = usePanelUser();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<PanelTask | null>(null);
  const tasks = useMemo(() => tasksFor(role), [role]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string | undefined>).detail;
      const task = id ? taskById(id) : undefined;
      setSelected(task && tasks.includes(task) ? task : null);
      setQuery("");
      setOpen(true);
    };
    window.addEventListener(OPEN_HELP_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_HELP_EVENT, onOpen);
  }, [tasks]);

  const q = query.trim();
  const visible = q ? tasks.filter((t) => matchesSearch(q, t.title, `${t.title} ${t.keywords} ${TASK_MOMENTS[t.moment]}`)) : tasks;
  const groups = (Object.keys(TASK_MOMENTS) as TaskMoment[])
    .map((moment) => ({ moment, items: visible.filter((t) => t.moment === moment) }))
    .filter((g) => g.items.length > 0);

  function go(task: PanelTask) {
    setOpen(false);
    // Espera a janela fechar: a do agendamento/venda abre por cima logo depois.
    setTimeout(() => runTask(task, (href) => router.push(href)), 220);
  }

  return (
    <Modal open={open} onClose={() => setOpen(false)} title={selected ? undefined : "Como faço?"} widthClassName="max-w-2xl">
      {selected ? (
        <div className="space-y-6">
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-base font-medium text-brand-moss transition hover:bg-brand-sage/15"
          >
            <ArrowLeft size={18} aria-hidden="true" /> Ver todas as tarefas
          </button>

          <div className="flex items-start gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-sage/20 text-brand-moss">
              <selected.icon size={26} strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-graphite/70">{TASK_MOMENTS[selected.moment]}</p>
              <h2 className="mt-1 font-serif text-2xl leading-tight text-brand-forest sm:text-3xl">{selected.title}</h2>
            </div>
          </div>

          <ol className="space-y-3">
            {selected.steps.map((step, i) => (
              <li key={i} className="flex gap-3 rounded-2xl bg-brand-cream/70 p-4 text-base leading-relaxed text-brand-graphite/85 sm:text-lg">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-forest text-sm font-bold text-brand-ink">
                  {i + 1}
                </span>
                <span className="pt-0.5">
                  <StepText text={step} />
                </span>
              </li>
            ))}
          </ol>

          <button
            type="button"
            onClick={() => go(selected)}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-brand-forest px-6 text-lg font-semibold text-brand-ink shadow-softer transition hover:brightness-105 active:scale-[0.99]"
          >
            {goLabel(selected)} <ArrowRight size={20} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          <p className="text-base text-brand-graphite/70">Escolha o que você quer fazer. Mostramos o passo a passo e levamos você até lá.</p>

          <label className="flex min-h-12 items-center gap-3 rounded-2xl border border-brand-beige bg-white px-4 focus-within:border-brand-sage">
            <Search size={18} className="shrink-0 text-brand-graphite/70" aria-hidden="true" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ex.: agendar, pagar conta, caixa"
              aria-label="Procurar tarefa"
              className="h-12 min-w-0 flex-1 bg-transparent text-base text-brand-graphite outline-none placeholder:text-brand-graphite/65"
            />
          </label>

          {groups.length === 0 ? (
            <p className="rounded-2xl bg-brand-cream/70 px-4 py-6 text-center text-base text-brand-graphite/70">
              Nada com esse nome. Tente outra palavra, como “agenda” ou “venda”.
            </p>
          ) : (
            groups.map(({ moment, items }) => (
              <section key={moment} className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-graphite/70">{TASK_MOMENTS[moment]}</h3>
                <ul className="space-y-2">
                  {items.map((task) => (
                    <li key={task.id}>
                      <button
                        type="button"
                        onClick={() => setSelected(task)}
                        className={cn(
                          "group flex min-h-14 w-full items-center gap-3 rounded-2xl border border-brand-beige bg-white px-4 py-3 text-left transition",
                          "hover:border-brand-sage hover:bg-brand-sage/10 active:scale-[0.99]"
                        )}
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-sage/20 text-brand-moss">
                          <task.icon size={20} strokeWidth={1.75} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1 text-base font-medium text-brand-graphite">{task.title}</span>
                        <ChevronRight size={18} className="shrink-0 text-brand-graphite/70 transition group-hover:translate-x-0.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      )}
    </Modal>
  );
}
