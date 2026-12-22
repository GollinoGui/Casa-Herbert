import {
  Ban,
  BellRing,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CircleDollarSign,
  ClipboardCheck,
  ClipboardList,
  FileText,
  HandCoins,
  ListChecks,
  Lock,
  LockOpen,
  PackageCheck,
  PencilLine,
  Plus,
  Receipt,
  ReceiptText,
  Truck,
  TrendingUp,
  Type,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { canAccessPath, type PanelRole } from "@/lib/auth/permissions";

/**
 * Tarefas do dia a dia, escritas do jeito que a pessoa pensa ("quero agendar"),
 * cada uma com o passo a passo e o botão que já leva lá. Usadas pela central
 * "O que você quer fazer?", pelos atalhos do Início e pela busca.
 */

/** Modais que abrem em qualquer tela (ficam no ShortcutBar, montado no layout). */
export type PanelActionId = "sale" | "receipt" | "appointment" | "quote";

export const OPEN_ACTION_EVENT = "painel:acao";
export const OPEN_HELP_EVENT = "painel:ajuda";
export const SPOTLIGHT_EVENT = "painel:destaque";

export interface SpotlightRequest {
  /** Valor do atributo data-guia do elemento que vai piscar. */
  target: string;
  /** Só procura o elemento depois que a navegação chegar nesta página. */
  path: string;
  /** Nome do botão, para o aviso "Clique no botão que está piscando". */
  label: string;
}

export const TASK_MOMENTS = {
  comeco: "Comecei o dia",
  atendimento: "Agenda e clientes",
  dinheiro: "Dinheiro e vendas",
  fim: "Fim do dia",
  ajustes: "Deixar o painel do meu jeito",
} as const;
export type TaskMoment = keyof typeof TASK_MOMENTS;

export interface PanelTask {
  id: string;
  moment: TaskMoment;
  /** Como a pessoa pediria. */
  title: string;
  /** Rótulo curto para o atalho do Início. */
  short: string;
  icon: LucideIcon;
  /** Palavras que a busca também aceita. */
  keywords: string;
  /** Passos; **trecho** vira negrito. */
  steps: string[];
  go: { action: PanelActionId } | { href: string; spotlight?: { target: string; label: string } };
  adminOnly?: boolean;
}

export const PANEL_TASKS: PanelTask[] = [
  {
    id: "abrir-caixa",
    moment: "comeco",
    title: "Abrir o caixa",
    short: "Abrir o caixa",
    icon: LockOpen,
    keywords: "começar dia manhã troco gaveta abrir caixa",
    steps: [
      "Clique em **Me leve lá**. Vai abrir a tela do Caixa.",
      "Clique no botão **Abrir o caixa**.",
      "Pronto. Se esquecer, não tem problema: o caixa abre sozinho na primeira venda do dia.",
    ],
    go: { href: "/admin/caixa", spotlight: { target: "abrir-caixa", label: "Abrir o caixa" } },
    adminOnly: true,
  },
  {
    id: "ver-hoje",
    moment: "comeco",
    title: "Ver quem vem hoje",
    short: "Agenda de hoje",
    icon: CalendarDays,
    keywords: "hoje agenda clientes do dia horários quem vem",
    steps: [
      "Clique em **Me leve lá**. Vai abrir a Agenda.",
      "Cada quadrinho é um atendimento. Clique nele para ver o cliente, o serviço e o telefone.",
      "As faixas listradas são horários bloqueados (almoço, ausência).",
    ],
    go: { href: "/admin/agenda" },
  },
  {
    id: "lembretes",
    moment: "comeco",
    title: "Mandar as confirmações e lembretes no WhatsApp",
    short: "Mandar lembretes",
    icon: BellRing,
    keywords: "whatsapp mensagem lembrete confirmação avisar cliente",
    steps: [
      "Clique em **Me leve lá**. O quadro **Mensagens para enviar** vai piscar no Início.",
      "Em cada cliente, clique em **Enviar**. O WhatsApp abre com a mensagem pronta.",
      "No WhatsApp, é só apertar enviar. O cliente sai da lista.",
    ],
    go: { href: "/admin", spotlight: { target: "lembretes", label: "Mensagens para enviar" } },
  },
  {
    id: "agendar",
    moment: "atendimento",
    title: "Marcar um horário para um cliente",
    short: "Agendar",
    icon: CalendarPlus,
    keywords: "agendar agendamento marcar horário novo cliente ligou",
    steps: [
      "Clique em **Agendar agora**. Abre a janela de novo agendamento.",
      "Escolha o cliente pelo nome. Se for a primeira vez dele, marque **Novo cliente** e digite nome e telefone.",
      "Escolha o serviço, o dia e um dos horários livres que aparecem.",
      "Clique em **Criar agendamento**. Ele já aparece na Agenda.",
    ],
    go: { action: "appointment" },
  },
  {
    id: "pedidos-site",
    moment: "atendimento",
    title: "Confirmar os pedidos de horário que chegaram",
    short: "Confirmar pedidos",
    icon: ClipboardCheck,
    keywords: "pedido pendente confirmar aceitar recusar site",
    steps: [
      "Clique em **Me leve lá**. Abre a lista só com os pedidos esperando resposta.",
      "Clique no pedido para abrir.",
      "Clique em **Confirmar** (ou recuse, se não der). Depois avise o cliente pelo botão do WhatsApp.",
    ],
    go: { href: "/admin/agendamentos?status=PENDING" },
  },
  {
    id: "remarcar",
    moment: "atendimento",
    title: "Remarcar ou desmarcar um horário",
    short: "Remarcar",
    icon: CalendarClock,
    keywords: "remarcar mudar horário trocar dia desmarcar cancelar faltou",
    steps: [
      "Clique em **Me leve lá**. Vai abrir a Agenda.",
      "Para mudar o horário, segure o atendimento e arraste para o novo horário.",
      "Ou clique no atendimento e use **Remarcar**. Para desmarcar, use **Cancelar** na mesma janela.",
    ],
    go: { href: "/admin/agenda" },
  },
  {
    id: "receber-atendimento",
    moment: "atendimento",
    title: "O cliente terminou: receber e concluir",
    short: "Receber atendimento",
    icon: CircleDollarSign,
    keywords: "terminou atendimento concluir finalizar receber pagar cobrar cliente pagou",
    steps: [
      "Clique em **Me leve lá**. Vai abrir a Agenda.",
      "Clique no atendimento do cliente.",
      "Clique em **Finalizar e receber**, escolha como ele pagou (dinheiro, Pix, cartão) e confirme.",
      "Se ele levou algum produto, adicione antes de finalizar.",
      "Se ele tem conta de outro dia em aberto, ela aparece ali: marque para receber tudo junto.",
    ],
    go: { href: "/admin/agenda" },
    adminOnly: true,
  },
  {
    id: "novo-cliente",
    moment: "atendimento",
    title: "Cadastrar um cliente novo",
    short: "Novo cliente",
    icon: UserPlus,
    keywords: "cadastrar cliente novo ficha telefone",
    steps: [
      "Clique em **Me leve lá**. Vai abrir a tela de Clientes.",
      "Clique no botão **Novo**, que vai estar piscando.",
      "Digite o nome e o telefone com DDD e salve.",
    ],
    go: { href: "/admin/clientes", spotlight: { target: "novo-cliente", label: "Novo" } },
  },
  {
    id: "lista-espera",
    moment: "atendimento",
    title: "O dia está cheio: anotar na lista de espera",
    short: "Lista de espera",
    icon: ListChecks,
    keywords: "lista de espera dia cheio vaga encaixe",
    steps: [
      "Clique em **Me leve lá**. Vai abrir a Lista de espera.",
      "Clique em **Adicionar à lista**, escolha o cliente, o dia e o período (manhã ou tarde).",
      "Quando abrir uma vaga, o sino avisa e o cartão do cliente fica destacado.",
    ],
    go: { href: "/admin/lista-de-espera", spotlight: { target: "lista-espera", label: "Adicionar à lista" } },
  },
  {
    id: "bloquear",
    moment: "atendimento",
    title: "Não vou atender num horário (bloquear)",
    short: "Bloquear horário",
    icon: Ban,
    keywords: "bloquear folga ausência médico fechar horário almoço",
    steps: [
      "Clique em **Me leve lá**. Vai abrir a tela de Bloqueios.",
      "Clique em **Novo bloqueio**, escolha o dia e o horário e salve.",
      "Ninguém consegue agendar nesse horário até você apagar o bloqueio.",
    ],
    go: { href: "/admin/bloqueios", spotlight: { target: "novo-bloqueio", label: "Novo bloqueio" } },
  },
  {
    id: "vender",
    moment: "dinheiro",
    title: "Vender um produto",
    short: "Vender",
    icon: Plus,
    keywords: "vender venda produto shampoo loja",
    steps: [
      "Clique em **Vender agora**. Abre a janela de venda.",
      "Escolha o cliente e adicione os produtos (pela busca ou lendo o código de barras).",
      "Diga como foi pago: agora, em parte ou se fica para depois. Confirme.",
    ],
    go: { action: "sale" },
    adminOnly: true,
  },
  {
    id: "corrigir-venda",
    moment: "dinheiro",
    title: "Corrigir uma venda lançada errada",
    short: "Corrigir venda",
    icon: PencilLine,
    keywords: "corrigir editar alterar mudar consertar venda errada errei desconto valor produto errado pagamento forma trocar",
    steps: [
      "Clique em **Me leve lá**. Vai abrir a tela de Vendas.",
      "Ache a venda e clique em **Corrigir venda**. A janela abre com tudo como foi lançado.",
      "Arrume o que estiver errado (itens, desconto, forma de pagamento, data) e clique em **Salvar correção**.",
      "A venda antiga é cancelada e a certa fica no lugar. Estoque, caixa e comissão acertam sozinhos.",
    ],
    go: { href: "/admin/vendas" },
    adminOnly: true,
  },
  {
    id: "orcamento",
    moment: "dinheiro",
    title: "Fazer um orçamento para o cliente",
    short: "Orçamento",
    icon: FileText,
    keywords: "orçamento orcamento proposta avaliação pacote quanto custa preço mandar whatsapp pdf",
    steps: [
      "Clique em **Montar agora**. Abre a janela do orçamento.",
      "Escolha o cliente e adicione os serviços, pacotes e produtos que vão ser usados. Dá para mudar o valor e dar desconto em reais ou em porcentagem (botões **R$** e **%**).",
      "Clique em **Enviar no WhatsApp** (a mensagem já vai pronta) em **Baixar PDF** para mandar o arquivo, ou em **Imprimir** para sair direto na impressora.",
      "O orçamento não fica gravado nem mexe no estoque. Se o cliente fechar, lance a venda normalmente.",
    ],
    go: { action: "quote" },
    adminOnly: true,
  },
  {
    id: "comanda",
    moment: "dinheiro",
    title: "Separar produto para a cliente passar e pegar depois (comanda)",
    short: "Comanda",
    icon: ClipboardList,
    keywords: "comanda separar guardar reservar produto shampoo condicionador retirar passar pegar depois sacola imprimir etiqueta sem fechar venda aberta reabrir acrescentar mais um",
    steps: [
      "Clique em **Vender agora**, escolha a cliente e adicione os produtos.",
      "Em **Ainda não vai pagar?**, coloque o dia que ela vai passar (se souber) e clique em **Imprimir comanda** para colar na sacola.",
      "Clique em **Guardar sem fechar**. O produto fica separado, mas o estoque só baixa quando a venda fechar.",
      "Quando ela chegar, vá em **Vendas** > **Comandas abertas** > **Abrir comanda**. Dá para acrescentar outro produto ou um serviço e imprimir de novo.",
      "Para receber, escolha o pagamento e clique em **Fechar venda**. Se ela marcou horário, a comanda aparece no **Finalizar atendimento** para juntar na mesma venda.",
    ],
    go: { action: "sale" },
    adminOnly: true,
  },
  {
    id: "separar-produto",
    moment: "atendimento",
    title: "Separar shampoo ou outro produto para a cliente levar no horário",
    short: "Separar produto",
    icon: PackageCheck,
    keywords: "separar guardar reservar produto shampoo condicionador levar sacola etiqueta imprimir pré venda pre-venda encomenda",
    steps: [
      "Ao marcar o horário, em **Separar produtos para o cliente**, clique em **Adicionar produto** e escolha. Se o horário já existe, abra o agendamento na Agenda e faça o mesmo.",
      "Depois de salvar, clique em **Imprimir etiqueta** e cole na sacola. **Avisar no WhatsApp** manda a lista com o valor para a cliente.",
      "O produto fica separado (sai do disponível, mas o estoque só baixa na venda). No dia, em **Finalizar atendimento**, ele já vem na venda.",
      "No **Finalizar atendimento**, **Imprimir comanda** imprime tudo com o total sem fechar a venda, se ela ainda for levar mais alguma coisa.",
      "A lista de tudo que está separado fica em **Estoque**, no quadro **Separados para clientes**.",
    ],
    go: { href: "/admin/agenda" },
    adminOnly: true,
  },
  {
    id: "comprovante",
    moment: "dinheiro",
    title: "Lançar um Pix ou cartão pela foto do comprovante",
    short: "Comprovante",
    icon: ReceiptText,
    keywords: "comprovante pix maquininha foto print cartão",
    steps: [
      "Clique em **Fazer agora**. Abre a janela do comprovante.",
      "Escolha a foto ou o PDF do comprovante.",
      "O painel lê o valor e quem pagou. Confira e confirme.",
    ],
    go: { action: "receipt" },
    adminOnly: true,
  },
  {
    id: "cliente-pagou-divida",
    moment: "dinheiro",
    title: "Um cliente pagou o que estava devendo",
    short: "Receber dívida",
    icon: HandCoins,
    keywords: "fiado devendo pendência receber cobrar deve",
    steps: [
      "Clique em **Me leve lá**. Vai abrir Contas a receber.",
      "Ache o cliente na lista e clique em **Receber**.",
      "Vai pagar mais de uma conta? Clique em **Receber tudo**, ou marque as outras na tela que abriu.",
      "Informe quanto ele pagou e como. Se pagou só uma parte, o resto continua na lista.",
    ],
    go: { href: "/admin/contas-a-receber" },
    adminOnly: true,
  },
  {
    id: "pagar-conta",
    moment: "dinheiro",
    title: "Paguei uma conta (luz, aluguel, fornecedor)",
    short: "Pagar conta",
    icon: Receipt,
    keywords: "pagar conta boleto luz água aluguel despesa",
    steps: [
      "Clique em **Me leve lá**. Vai abrir Contas a pagar.",
      "Se a conta já está na lista, clique em **Dar baixa** nela e confira o valor e a data.",
      "Se é uma conta nova, clique em **Lançar conta** e marque que já está paga.",
    ],
    go: { href: "/admin/contas-a-pagar", spotlight: { target: "lancar-conta", label: "Lançar conta" } },
    adminOnly: true,
  },
  {
    id: "compra",
    moment: "dinheiro",
    title: "Chegou mercadoria do fornecedor",
    short: "Registrar compra",
    icon: Truck,
    keywords: "compra mercadoria fornecedor chegou estoque entrada",
    steps: [
      "Clique em **Me leve lá**. Vai abrir Compras.",
      "Clique em **Nova compra** e adicione os produtos com a quantidade e o custo.",
      "O estoque sobe na hora. Se pagou na hora, marque **Já paguei**.",
    ],
    go: { href: "/admin/compras", spotlight: { target: "nova-compra", label: "Nova compra" } },
    adminOnly: true,
  },
  {
    id: "fechar-caixa",
    moment: "fim",
    title: "Fechar o caixa",
    short: "Fechar o caixa",
    icon: Lock,
    keywords: "fechar caixa fim do dia encerrar gaveta",
    steps: [
      "Clique em **Me leve lá**. Vai abrir a tela do Caixa.",
      "Clique em **Fechar o caixa**.",
      "Confira o resumo do dia e confirme. Contar a gaveta é opcional.",
    ],
    go: { href: "/admin/caixa", spotlight: { target: "fechar-caixa", label: "Fechar o caixa" } },
    adminOnly: true,
  },
  {
    id: "quanto-entrou",
    moment: "fim",
    title: "Ver quanto entrou hoje",
    short: "Quanto entrou",
    icon: TrendingUp,
    keywords: "quanto entrou faturamento ganhei relatório saldo resultado",
    steps: [
      "Clique em **Me leve lá**. Vai abrir o Saldo e extrato.",
      "No topo aparece o saldo. Embaixo, cada entrada e saída do período.",
      "Para ver por mês ou por forma de pagamento, use Relatórios no menu.",
    ],
    go: { href: "/admin/financeiro" },
    adminOnly: true,
  },
  {
    id: "confirmar-amanha",
    moment: "fim",
    title: "Ver quem vem amanhã",
    short: "Agenda de amanhã",
    icon: CalendarCheck,
    keywords: "amanhã próximo dia agenda semana",
    steps: [
      "Clique em **Me leve lá**. Vai abrir a Agenda.",
      "Use a seta para a direita, no canto de cima da agenda, para ir para o dia seguinte.",
    ],
    go: { href: "/admin/agenda" },
  },
  {
    id: "letras-maiores",
    moment: "ajustes",
    title: "Deixar as letras maiores",
    short: "Letras maiores",
    icon: Type,
    keywords: "letra grande maior fonte enxergar tamanho texto zoom",
    steps: [
      "Clique em **Me leve lá**. Vai abrir Configurações, na parte Este aparelho.",
      "Em **Tamanho do texto**, escolha **Grande**.",
      "Vale só para este aparelho. No celular, dá para escolher também os botões da barra de baixo.",
    ],
    go: { href: "/admin/configuracoes?aba=aparelho" },
  },
];

export function tasksFor(role: PanelRole): PanelTask[] {
  return PANEL_TASKS.filter((t) => {
    if (t.adminOnly && role !== "admin") return false;
    return "href" in t.go ? canAccessPath(role, t.go.href.split("?")[0]) : true;
  });
}

export function taskById(id: string): PanelTask | undefined {
  return PANEL_TASKS.find((t) => t.id === id);
}

/** Rótulo do botão principal: ação abre na hora; página leva até lá. */
export function goLabel(task: PanelTask): string {
  if (!("action" in task.go)) return "Me leve lá";
  return task.go.action === "appointment" ? "Agendar agora" : task.go.action === "sale" ? "Vender agora" : task.go.action === "quote" ? "Montar agora" : "Fazer agora";
}

/** Executa a tarefa (só no navegador): abre o modal ou leva até a página e faz o botão piscar. */
export function runTask(task: PanelTask, push: (href: string) => void) {
  if ("action" in task.go) {
    window.dispatchEvent(new CustomEvent<PanelActionId>(OPEN_ACTION_EVENT, { detail: task.go.action }));
    return;
  }
  const { href, spotlight } = task.go;
  if (spotlight) {
    const detail: SpotlightRequest = { target: spotlight.target, label: spotlight.label, path: href.split("?")[0] };
    window.dispatchEvent(new CustomEvent<SpotlightRequest>(SPOTLIGHT_EVENT, { detail }));
  }
  push(href);
}

export function openHelp(taskId?: string) {
  window.dispatchEvent(new CustomEvent<string | undefined>(OPEN_HELP_EVENT, { detail: taskId }));
}

/**
 * Atalhos grandes do Início pela hora: de manhã o que abre o dia, à tarde o
 * atendimento, a partir das 17h o que fecha. "Abrir o caixa" só de manhã com ele fechado;
 * "Fechar" só à noite com ele aberto.
 */
export function suggestedTaskIds(now: string, cashOpen: boolean | null): string[] {
  const hour = Number(now.slice(0, 2));
  if (hour < 12) return [...(cashOpen === false ? ["abrir-caixa"] : []), "agendar", "ver-hoje", "lembretes", "receber-atendimento", "vender"];
  if (hour < 17) return ["agendar", "receber-atendimento", "vender", "comprovante", "ver-hoje", "lembretes"];
  return [...(cashOpen ? ["fechar-caixa"] : []), "receber-atendimento", "agendar", "quanto-entrou", "confirmar-amanha"];
}
