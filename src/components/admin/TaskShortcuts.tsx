"use client";

import { useRouter } from "next/navigation";
import { LifeBuoy } from "lucide-react";
import { usePanelUser } from "@/components/admin/PanelUserProvider";
import { cn } from "@/lib/utils/cn";
import { nowTimeStr } from "@/lib/utils/date-format";
import { openHelp, runTask, suggestedTaskIds, tasksFor } from "@/lib/panel/tasks";

const MAX_TILES = 5;

/**
 * "O que você quer fazer agora?": botões grandes que mudam com a hora do dia
 * (abrir o caixa de manhã, fechar à noite) e o último abre a central com todos os passo a passo.
 */
export function TaskShortcuts({ cashOpen }: { cashOpen: boolean | null }) {
  const router = useRouter();
  const { role } = usePanelUser();
  const allowed = tasksFor(role);
  const tiles = suggestedTaskIds(nowTimeStr(), cashOpen)
    .map((id) => allowed.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => !!t)
    .slice(0, MAX_TILES);

  const tileClass =
    "cartao-vivo group flex min-h-[6.5rem] flex-col justify-between gap-3 rounded-[22px] border p-4 text-left shadow-softer transition active:scale-[0.98] sm:p-5";

  return (
    <section aria-labelledby="atalhos-titulo" className="space-y-3">
      <h2 id="atalhos-titulo" className="font-serif text-xl text-brand-forest">
        O que você quer fazer agora?
      </h2>
      <ul data-cascata className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
        {tiles.map((task, i) => (
          <li key={task.id}>
            <button
              type="button"
              onClick={() => runTask(task, (href) => router.push(href))}
              className={cn(
                tileClass,
                "w-full",
                i === 0 ? "border-transparent bg-brand-forest text-brand-ink" : "border-brand-beige bg-white text-brand-graphite hover:border-brand-sage"
              )}
            >
              <span
                className={cn(
                  "flex h-11 w-11 items-center justify-center rounded-2xl",
                  i === 0 ? "bg-brand-ink/10" : "bg-brand-sage/20 text-brand-moss"
                )}
              >
                <task.icon size={22} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <span className="text-base font-semibold leading-tight">{task.short}</span>
            </button>
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={() => openHelp()}
            className={cn(tileClass, "w-full border-dashed border-brand-sage bg-brand-sage/10 text-brand-graphite hover:bg-brand-sage/20")}
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-brand-moss">
              <LifeBuoy size={22} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="text-base font-semibold leading-tight">
              Como faço?
              <span className="mt-0.5 block text-xs font-normal text-brand-graphite/60">Passo a passo de tudo</span>
            </span>
          </button>
        </li>
      </ul>
    </section>
  );
}
