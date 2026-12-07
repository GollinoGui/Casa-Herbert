import Link from "next/link";
import { cn } from "@/lib/utils/cn";

const TABS = [
  { value: "extrato", label: "Saldo e extrato", href: "/admin/financeiro" },
  { value: "caixa", label: "Abrir e fechar o caixa", href: "/admin/caixa" },
] as const;

export function FinanceTabs({ current }: { current: (typeof TABS)[number]["value"] }) {
  return (
    <nav className="inline-flex rounded-xl bg-brand-cream/70 p-1" aria-label="Financeiro">
      {TABS.map((t) => (
        <Link
          key={t.value}
          href={t.href}
          aria-current={current === t.value ? "page" : undefined}
          className={cn(
            "alvo-cheio rounded-lg px-3 py-2 text-sm font-medium transition",
            current === t.value ? "bg-white text-brand-forest shadow-softer" : "text-brand-graphite/70 hover:text-brand-graphite"
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
