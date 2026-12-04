import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/PageHeader";
import { PayablesManager } from "@/components/admin/PayablesManager";
import { generateRecurringPayables, listPayablesForMonth, listRecurringBills } from "@/lib/data/payables";
import { todayDateStr } from "@/lib/utils/date-format";

export const metadata: Metadata = { title: "Contas a pagar" };

export default async function ContasAPagarPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const today = todayDateStr();
  const currentMonth = `${today.slice(0, 7)}-01`;
  const asked = typeof searchParams.mes === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(searchParams.mes) ? `${searchParams.mes}-01` : null;
  const month = asked ?? currentMonth;

  // A conta fixa de cada mês nasce quando o mês é aberto (idempotente). Meses passados não são recriados.
  await Promise.all([
    generateRecurringPayables(currentMonth),
    month > currentMonth ? generateRecurringPayables(month) : null,
  ]);
  const [payables, recurringBills] = await Promise.all([
    listPayablesForMonth(month, { includeOverdue: month === currentMonth }),
    listRecurringBills(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Financeiro"
        title="Contas a pagar"
        guideKey="contas-a-pagar"
        guide={[
          <>
            Cada mês tem a sua lista. Use as setas ao lado do nome do mês para ver o mês que vem ou o anterior. As contas
            atrasadas de meses anteriores aparecem no mês atual até você dar baixa.
          </>,
          <>
            <strong>Para dar baixa numa conta paga</strong>: clique em <strong>Dar baixa</strong> na conta, confira o valor da
            fatura e a data em que pagou (pode ser um dia que já passou).
          </>,
          <>
            Conta nova? Clique em <strong>Lançar conta</strong> e escolha o tipo: <strong>conta fixa</strong> (repete todo mês,
            como luz e aluguel), <strong>despesa variável</strong> (material, conserto) ou <strong>reforma e
            investimento</strong>. Dá para parcelar (3x) e para lançar já paga.
          </>,
          <>
            Pagou com o dinheiro que sobrou do mês passado (no banco)? Marque <strong>Paguei com o saldo do mês anterior</strong>
            : o extrato mostra o resultado do mês sem essa conta.
          </>,
          <>Vermelho: atrasada. Laranja: vence hoje. Verde: paga.</>,
        ]}
      />
      <PayablesManager payables={payables} recurringBills={recurringBills} month={month} today={today} />
    </div>
  );
}
