"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { MousePointerClick, X } from "lucide-react";
import { SPOTLIGHT_EVENT, type SpotlightRequest } from "@/lib/panel/tasks";

const CLASS = "guia-destaque";
const FIND_TRIES = 40;
const FIND_EVERY_MS = 150;
const SHOW_MS = 12000;

/**
 * "Me leve lá": depois da navegação, acha o elemento com data-guia, rola até ele,
 * faz piscar e mostra embaixo qual botão clicar. Some no clique ou depois de 12 s.
 * A página pode demorar a carregar, então procura por alguns segundos.
 */
export function GuideSpotlight() {
  const pathname = usePathname();
  const [request, setRequest] = useState<SpotlightRequest | null>(null);
  const [found, setFound] = useState(false);

  useEffect(() => {
    const onRequest = (e: Event) => {
      setFound(false);
      setRequest((e as CustomEvent<SpotlightRequest>).detail);
    };
    window.addEventListener(SPOTLIGHT_EVENT, onRequest);
    return () => window.removeEventListener(SPOTLIGHT_EVENT, onRequest);
  }, []);

  useEffect(() => {
    if (!request || pathname !== request.path) return;
    let element: HTMLElement | null = null;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const stop = () => setRequest(null);

    const find = () => {
      element = document.querySelector<HTMLElement>(`[data-guia="${request.target}"]`);
      if (!element) {
        if (++tries < FIND_TRIES) timer = setTimeout(find, FIND_EVERY_MS);
        else stop();
        return;
      }
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      element.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
      element.classList.add(CLASS);
      element.addEventListener("click", stop, { once: true });
      setFound(true);
      timer = setTimeout(stop, SHOW_MS);
    };
    find();

    return () => {
      clearTimeout(timer);
      if (element) {
        element.classList.remove(CLASS);
        element.removeEventListener("click", stop);
      }
      setFound(false);
    };
  }, [request, pathname]);

  return (
    <AnimatePresence>
      {request && found ? (
        <motion.div
          key={request.target}
          role="status"
          className="fixed inset-x-3 bottom-[calc(1rem+var(--barra-atalhos))] z-[60] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-brand-beige bg-white p-4 text-brand-graphite shadow-lift lg:bottom-8"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-forest text-brand-ink">
            <MousePointerClick size={20} aria-hidden="true" />
          </span>
          <p className="min-w-0 flex-1 text-base leading-snug">
            Clique no que está piscando: <strong>{request.label}</strong>
          </p>
          <button
            type="button"
            onClick={() => setRequest(null)}
            aria-label="Fechar aviso"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-brand-graphite/60 transition hover:bg-brand-cream hover:text-brand-graphite"
          >
            <X size={18} />
          </button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
