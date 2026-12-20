import type { Metadata } from "next";
import { getAllProducts, getStockForecast, type StockForecast } from "@/lib/data/products";
import { listBrands } from "@/lib/data/commissions";
import { getProductReservations } from "@/lib/data/product-reservations";
import { PageHeader } from "@/components/admin/PageHeader";
import { ProductsManager } from "@/components/admin/ProductsManager";

export const metadata: Metadata = { title: "Estoque" };

export default async function EstoquePage() {
  const [products, brands, reservations, forecast] = await Promise.all([
    getAllProducts(),
    listBrands(),
    getProductReservations(),
    // Previsão é ajuda, não pode derrubar a página.
    getStockForecast().catch((error): Record<string, StockForecast> => {
      console.error("[estoque] previsão:", error instanceof Error ? error.message : error);
      return {};
    }),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Estoque"
        title="Produtos e estoque"
        guideKey="estoque"
        guide={[
          <>
            <strong>Novo produto</strong>: nome, preço de venda e, se tiver, o código de barras (digite ou leia com a câmera).
          </>,
          <>
            <strong>Ler código de barras</strong> encontra o produto na hora. Se o código não existir, abre o cadastro já
            preenchido.
          </>,
          <>O estoque baixa sozinho em cada venda e sobe em cada compra. Editar a quantidade aqui é só para acertar a contagem.</>,
          <>
            <strong>Separados</strong>: o que a cliente pediu para guardar fica no agendamento dela (Adicionar produto) ou, se
            ela só vai passar para pegar, numa comanda (Vender agora &gt; Guardar sem fechar). Aqui aparece a lista, com a
            etiqueta para a sacola. O separado sai do disponível e libera quando o atendimento é finalizado ou cancelado, ou
            quando a comanda é fechada ou excluída.
          </>,
          <>Produtos com 3 unidades ou menos aparecem em vermelho. Use o filtro “Estoque baixo” para montar o pedido.</>,
          <>
            <strong>Acaba em ~N dias</strong> é a previsão pelo uso dos últimos 30 dias: vendas mais o que os serviços gastam (a
            receita de cada serviço).
          </>,
        ]}
      />
      <ProductsManager products={products} brands={brands} forecast={forecast} reservations={reservations} />
    </div>
  );
}
