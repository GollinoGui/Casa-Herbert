"use client";

import { LifeBuoy } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { openHelp } from "@/lib/panel/tasks";

/** Abre a central "Como faço?" (HelpCenter). */
export function HelpButton({ className, withLabel }: { className?: string; withLabel?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => openHelp()}
      aria-label="Como faço? Passo a passo das tarefas"
      title="Como faço? Passo a passo das tarefas"
      className={cn("inline-flex items-center gap-2 transition", className)}
    >
      <LifeBuoy size={18} strokeWidth={1.8} aria-hidden="true" />
      {withLabel ? <span className="text-sm font-medium">Como faço?</span> : null}
    </button>
  );
}
