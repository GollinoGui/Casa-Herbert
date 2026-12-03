import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/PageHeader";
import { SalesManager } from "@/components/admin/SalesManager";
import { listCompletedWithoutServiceSale, listSales } from "@/lib/data/sales";
import { getAllProducts } from "@/lib/data/products";
import { getAllServices } from "@/lib/data/services";
import { monthRange, parseListFilters } from "@/lib/utils/list-filters";
import { todayDateStr } from "@/lib/utils/date-format";

export const metadata: Metadata = { title: "Serviços" };

export default async function ServicosPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const defaults = monthRange(todayDateStr());
  const filters = parseListFilters(searchParams, defaults);
  const dateFrom = filters.dateFrom || undefined;
  const dateTo = filters.dateTo || undefined;
  const [sales, withoutSale, products, services] = await Promise.all([
    listSales({ dateFrom, dateTo }),
    listCompletedWithoutServiceSale(dateFrom, dateTo),
    getAllProducts(),
    getAllServices(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Serviços"
        title="Serviços feitos"
        guideKey="servicos-feitos"
        guide={[
          <>Aqui aparecem os serviços cobrados: atendimentos finalizados com venda, pacotes vendidos e itens avulsos.</>,
          <>
            O normal é finalizar pelo atendimento na <strong>Agenda</strong>. Use <strong>Lançar serviço</strong> só para o que
            não passou pela agenda.
          </>,
          <>Sessões de pacote e atendimentos concluídos sem venda aparecem embaixo, sem somar no total.</>,
          <>
            Para cadastrar serviços, mudar preço, duração ou consumo de estoque, vá em{" "}
            <Link href="/admin/configuracoes?aba=servicos" className="font-medium underline underline-offset-2">
              Configurações &gt; Serviços
            </Link>
            .
          </>,
        ]}
      />
      <SalesManager scope="service" sales={sales} products={products} services={services} defaults={defaults} withoutSale={withoutSale} />
    </div>
  );
}
