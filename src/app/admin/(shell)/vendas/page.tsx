import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/PageHeader";
import { SalesManager } from "@/components/admin/SalesManager";
import { listSales } from "@/lib/data/sales";
import { getAllProducts } from "@/lib/data/products";
import { getAllServices } from "@/lib/data/services";
import { listSaleDrafts } from "@/lib/data/sale-drafts";
import { monthRange, parseListFilters } from "@/lib/utils/list-filters";
import { todayDateStr } from "@/lib/utils/date-format";

export const metadata: Metadata = { title: "Vendas" };

export default async function VendasPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const defaults = monthRange(todayDateStr());
  const filters = parseListFilters(searchParams, defaults);
  const [sales, products, services, drafts] = await Promise.all([
    listSales({ dateFrom: filters.dateFrom || undefined, dateTo: filters.dateTo || undefined }),
    getAllProducts(),
    getAllServices(),
    listSaleDrafts(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Vendas"
        title="Vendas"
        guideKey="vendas"
        guide={[
          <>
            <strong>Nova venda</strong>: escolha o cliente, adicione os produtos (pela busca ou lendo o código de barras) e diga
            se foi pago agora, em parte ou se fica em aberto.
          </>,
          <>
            <strong>Comanda</strong>: a cliente pediu para separar e vai passar depois, ou ainda pode levar mais alguma coisa?
            Monte a venda e clique em <strong>Guardar sem fechar</strong>. O produto fica separado, dá para imprimir para a
            sacola e acrescentar itens. Quando ela pagar, abra em <strong>Comandas abertas</strong> e clique em{" "}
            <strong>Fechar venda</strong>.
          </>,
          <>
            <strong>Registrar pelo comprovante</strong>: mande a foto do Pix ou da maquininha. O sistema lê o valor e quem
            pagou e sugere o produto pelo preço — confirme ou escolha o certo.
          </>,
          <>
            <strong>Montar orçamento</strong>: junte serviços, pacotes e produtos com os valores e mande ao cliente pelo WhatsApp
            ou em PDF. Não grava nada nem mexe no estoque.
          </>,
          <>Aqui ficam só os produtos. Cortes, escovas, pacotes e demais atendimentos ficam em <strong>Serviços</strong>.</>,
          <>Toda venda baixa o estoque na hora. O que fica em aberto aparece em Contas a receber.</>,
          <>
            Lançou errado? Clique em <strong>Corrigir venda</strong>, arrume os itens, o desconto ou o pagamento e salve: o
            estoque e o caixa acertam sozinhos. Se a venda nem deveria existir, use “Cancelar venda”.
          </>,
        ]}
      />
      <SalesManager scope="product" sales={sales} products={products} services={services} defaults={defaults} drafts={drafts} />
    </div>
  );
}
