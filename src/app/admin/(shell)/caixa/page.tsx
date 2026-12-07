import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/PageHeader";
import { FinanceTabs } from "@/components/admin/FinanceTabs";
import { CashClosingPanel } from "@/components/admin/CashClosingPanel";
import { getCashDrawerScreen } from "@/lib/data/cash-closings";

export const metadata: Metadata = { title: "Caixa" };

export default async function CaixaPage() {
  const { preview, current, past } = await getCashDrawerScreen();
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Financeiro"
        title="Abrir e fechar o caixa"
        guideKey="fechamento"
        guide={[
          <>
            No começo do dia, clique em <strong>Abrir o caixa</strong>. Se esquecer, ele abre sozinho na primeira venda.
          </>,
          <>Durante o dia, tudo que é lançado (vendas, recebimentos, contas pagas) aparece em Movimento, separado por forma de pagamento.</>,
          <>
            No fim do dia, clique em <strong>Fechar o caixa</strong>, confira o resumo e confirme.
          </>,
          <>
            Se contou a gaveta e o dinheiro não bateu, marque <strong>Contei a gaveta e não bateu</strong> no fechamento e informe o
            valor.
          </>,
          <>Cada caixa fechado fica no histórico ao lado.</>,
        ]}
      />
      <FinanceTabs current="caixa" />
      <CashClosingPanel preview={preview} current={current} past={past} />
    </div>
  );
}
