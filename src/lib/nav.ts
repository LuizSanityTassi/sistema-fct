import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftRight,
  HeartHandshake,
  BadgeDollarSign,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CalendarX2,
  Clock,
  FileCheck2,
  FileClock,
  Fingerprint,
  Gauge,
  Goal,
  Headset,
  History,
  Hourglass,
  Lock,
  TimerReset,
  Trophy,
  Bot,
  Banknote,
  Receipt,
  ReceiptText,
  PackageCheck,
  ShoppingCart,
  Upload,
  Building2,
  ChartColumn,
  ClipboardCheck,
  ClipboardList,
  Coins,
  HandCoins,
  FileText,
  FolderOpen,
  KeyRound,
  Landmark,
  Laptop,
  ListChecks,
  MessageCircle,
  MessageCircleQuestion,
  PenLine,
  Scale,
  ScanBarcode,
  LayoutDashboard,
  LifeBuoy,
  LockOpen,
  HeartPulse,
  ToggleRight,
  MapPinned,
  Megaphone,
  MonitorCog,
  ScrollText,
  ShieldAlert,
  Sheet,
  Signature,
  Send,
  Workflow,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Store,
  Tags,
  FileSpreadsheet,
  Target,
  TrendingUp,
  Tv,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  Network,
  Wrench,
} from "lucide-react";
import { papelEfetivo, type AppRole } from "@/lib/roles";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Papéis com acesso. Ausente = todo usuário autenticado. */
  papeis?: AppRole[];
  descricao: string;
  /** Não aparece no menu; serve só para a regra de acesso da rota. */
  oculto?: boolean;
  /** Aba de outra tela (o href dela): fica fora do menu, a tela de fora fica marcada e entra na busca rápida. */
  dentroDe?: string;
};

export type NavGrupo = {
  titulo?: string;
  /** Como o módulo aparece na tela de entrada (Portal de Gestão). */
  descricao?: string;
  icone?: LucideIcon;
  itens: NavItem[];
};

/** Folha da equipe: além do papel Gerente, abre para quem é o responsável no cadastro da filial (getSessao). */
export const ROTA_FOLHA_EQUIPE = "/folha-equipe";

/** Minhas vendas: abre para quem tem o código de vendedor do Trier ligado a ele (getSessao); o admin abre para conferir. */
export const ROTA_MINHAS_VENDAS = "/vendas/minhas";

// Fonte única de verdade do menu E da autorização de rota (ver `podeAcessar`).
// O que cada papel enxerga nos dados continua sendo decidido pelo RLS no banco.
/** Painel de Manutenção: também abre para quem tem o subcargo "Equipe de manutenção" (profiles.equipe_manutencao). */
export const ROTA_MANUTENCAO = "/manutencao";

export const NAV: NavGrupo[] = [
  {
    titulo: "Diretoria Estratégica",
    descricao: "Painel geral da rede, pendências de todos os setores e respostas prontas sobre lojas, pessoas e resultado.",
    icone: Target,
    itens: [
      {
        label: "Painel geral",
        href: "/dashboard",
        icon: LayoutDashboard,
        descricao: "Visão geral e acesso rápido aos módulos.",
      },
      {
        label: "Central de pendências",
        href: "/pendencias",
        icon: ListChecks,
        descricao: "O que precisa de ação agora, de todos os módulos (com o link já filtrado).",
      },
      {
        label: "Perguntas prontas",
        href: "/perguntas",
        icon: MessageCircleQuestion,
        descricao: "Respostas na hora: lojas com mais quebra, fornecedores com pendência, resultado por loja, horas extras e mais.",
      },
      {
        label: "Assistente IA",
        href: "/assistente",
        icon: Sparkles,
        papeis: ["admin", "financeiro", "rh", "contador", "coordenador"],
        descricao: "Pergunte em português sobre vendas, quebras, conciliação, pendências, DRE, caixa contábil, RH, folha e ponto; a IA responde com os dados que você já pode ver.",
      },
    ],
  },
  {
    titulo: "Folha",
    descricao: "Lançamentos do mês dos colaboradores vinculados ao gerente, só para consulta.",
    icone: Wallet,
    itens: [
      {
        label: "Folha da equipe",
        href: ROTA_FOLHA_EQUIPE,
        icon: Wallet,
        papeis: ["admin", "gerente"],
        descricao: "Horas extras, quebra de caixa e demais eventos do mês dos colaboradores vinculados a você. Só consulta.",
      },
    ],
  },
  {
    titulo: "RH",
    descricao: "Funcionários, documentos, ASO, folha de pagamento e canal de denúncias.",
    icone: Users,
    itens: [
      {
        label: "Funcionários",
        href: "/rh/funcionarios",
        icon: Users,
        papeis: ["admin", "rh", "gerente", "coordenador", "diretor_compras"],
        descricao: "Cadastro e situação dos funcionários por filial. Coordenador e diretor de compras: liberar a extra no ponto.",
      },
      {
        label: "Links de contratação",
        href: "/rh/contratacoes",
        icon: Users,
        papeis: ["admin", "rh"],
        descricao: "Link para a pessoa preencher o formulário de admissão e enviar os documentos (vale 72 horas).",
      },
      {
        label: "Organograma",
        href: "/rh/organograma",
        icon: Network,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Quem responde a quem, ligado aos funcionários do RH; montado pelo teclado e salvo em versões.",
      },
      {
        label: "Documentos",
        href: "/rh/documentos",
        icon: FileText,
        papeis: ["admin", "rh", "gerente"],
        descricao: "Documentos dos funcionários em armazenamento privado.",
      },
      {
        label: "Assinaturas",
        href: "/rh/assinaturas",
        icon: PenLine,
        papeis: ["admin", "rh", "gerente"],
        descricao: "Documentos que o RH mandou para o gerente colher a assinatura; devolvido, vai direto para a ficha.",
      },
      {
        label: "ASO",
        href: "/rh/aso",
        icon: Stethoscope,
        papeis: ["admin", "rh", "gerente"],
        descricao: "Exames ocupacionais e vencimentos.",
      },
      {
        label: "Folha de pagamento",
        href: "/rh/folha",
        icon: Wallet,
        papeis: ["admin", "rh"],
        descricao: "Registros de folha por competência.",
      },
      {
        label: "Lançamentos da folha",
        href: "/rh/lancamentos",
        icon: ClipboardList,
        papeis: ["admin", "rh"],
        descricao: "Horas extras, quebra de caixa e eventos do mês; gera a planilha da contabilidade (Domínio) por CNPJ.",
      },
      {
        label: "Canal de denúncias",
        href: "/denuncias",
        icon: ShieldAlert,
        descricao: "Denúncia anônima de assédio, fraude ou conduta errada; o comitê autorizado lê e responde.",
      },
    ],
  },
  {
    titulo: "Ponto Eletrônico",
    descricao: "Registro de ponto, espelho, banco de horas, escalas, ausências e fechamento do mês.",
    icone: Fingerprint,
    itens: [
      {
        label: "Meu ponto",
        href: "/ponto/registrar",
        icon: Fingerprint,
        descricao: "Suas marcações, jornada e saldo do dia e o PIN do relógio (o ponto é batido só no relógio da loja).",
      },
      {
        label: "Espelho de ponto",
        href: "/ponto/espelho",
        icon: FileClock,
        descricao: "Marcações do mês dia a dia, horas trabalhadas, extras, faltas e saldo.",
      },
      {
        label: "Ajustes de ponto",
        href: "/ponto/ajustes",
        icon: TimerReset,
        descricao: "Pedir correção de marcação (com motivo) e, para o gestor, aprovar ou recusar.",
      },
      {
        label: "Justificativas",
        href: "/ponto/justificativas",
        icon: FileCheck2,
        descricao: "Justificar falta, atraso ou saída antecipada (com atestado) e, para o gestor, abonar ou recusar.",
      },
      {
        label: "Banco de horas",
        href: "/ponto/banco",
        icon: Hourglass,
        descricao: "Saldo, horas positivas e negativas, compensações e histórico mês a mês.",
      },
      {
        label: "Painel e equipe",
        href: "/ponto",
        icon: Gauge,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Quem está trabalhando, faltas, atrasos, extras, banco e alertas por filial; na aba Equipe e jornadas, a jornada, o PIN e a digital de cada um.",
      },
      {
        label: "Ponto por filial",
        href: "/ponto/filial",
        icon: Sheet,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Todos os colaboradores da filial lado a lado com as marcações de cada dia do período, faltas, extras e saldo.",
      },
      {
        label: "Relógio da filial",
        href: "/ponto/relogio",
        icon: Clock,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Relógio da loja em tela cheia, sem menu (o funcionário só coloca o dedo ou digita matrícula e PIN), e o login de relógio de cada filial.",
      },
      {
        label: "Equipe e jornadas",
        href: "/ponto/equipe",
        icon: CalendarClock,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Jornada de cada funcionário, PIN do relógio e situação do dia.",
        oculto: true,
        dentroDe: "/ponto",
      },
      {
        label: "Escalas",
        href: "/ponto/escalas",
        icon: CalendarDays,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Calendário do mês por funcionário: trocas de horário, folgas e plantões; na aba Modelos de jornada, as jornadas e os feriados.",
      },
      {
        label: "Simulador de escala 5x2",
        href: "/escalas",
        icon: CalendarRange,
        papeis: ["admin", "rh", "coordenador", "gerente"],
        descricao: "Folgas 5x2 por filial com cobertura de farmacêutico hora a hora, auditoria de jornada e descanso, ajustes dia a dia, escala oficial do mês e PDF/Excel.",
      },
      {
        label: "Modelos de jornada",
        href: "/ponto/jornadas",
        icon: Clock,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Jornadas fixas, escalas 12x36 e 6x1, tolerância, jornada padrão da filial e feriados.",
        oculto: true,
        dentroDe: "/ponto/escalas",
      },
      {
        label: "Ausências",
        href: "/ponto/ausencias",
        icon: CalendarX2,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Férias, atestados, afastamentos, abonos e folgas compensatórias.",
      },
      {
        label: "Relatórios do ponto",
        href: "/ponto/relatorios",
        icon: ChartColumn,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Horas trabalhadas, extras, faltas, atrasos, banco e marcações em Excel, CSV ou PDF.",
        oculto: true,
        dentroDe: "/ponto/fechamento",
      },
      {
        label: "Folha para assinatura",
        href: "/ponto/folha-assinatura",
        icon: Signature,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Cartão de ponto do período, uma folha por colaborador, com marcações, extras, faltas, noturno e carga, para conferir e assinar (PDF pelo navegador).",
      },
      {
        label: "Fechamento do mês",
        href: "/ponto/fechamento",
        icon: Lock,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Inconsistências do mês por filial; fechar (RH ou administrador) trava o ponto e lança o saldo no banco. Gerente e coordenador acompanham. Nas abas, os relatórios do ponto e a auditoria (quem mexeu em quê).",
      },
      {
        label: "Auditoria do ponto",
        href: "/ponto/auditoria",
        icon: History,
        papeis: ["admin", "rh", "gerente", "coordenador"],
        descricao: "Quem registrou, ajustou, aprovou, fechou ou reabriu, com antes e depois.",
        oculto: true,
        dentroDe: "/ponto/fechamento",
      },
    ],
  },
  {
    titulo: "Operações",
    descricao: "Chamados, quebras de caixa, sangrias, comprovantes de venda, filiais e relatórios das lojas.",
    icone: Store,
    itens: [
      {
        label: "Chamados",
        href: "/chamados",
        icon: LifeBuoy,
        descricao: "Abertura e acompanhamento de chamados.",
      },
      {
        label: "Indicadores de chamados",
        href: "/chamados/indicadores",
        icon: ChartColumn,
        papeis: ["admin", "ti", "rh", "financeiro", "coordenador", "manutencao", "compras", "marketing"],
        descricao: "SLA, tempo de primeira resposta e de resolução, por loja, por categoria e recorrentes.",
        oculto: true,
      },
      {
        label: "WhatsApp dos setores",
        href: "/chamados/whatsapp",
        icon: MessageCircle,
        papeis: ["admin"],
        descricao: "Chamado aberto vai sozinho para o grupo de WhatsApp do setor (agente do escritório, sem custo).",
      },
      {
        label: "Quebras de caixa",
        href: "/caixa",
        icon: Coins,
        papeis: ["admin", "financeiro", "coordenador", "gerente", "usuario"],
        descricao: "Quebras de caixa: o gestor da loja justifica; o colaborador vê as do caixa dele.",
      },
      {
        label: "Sangrias",
        href: "/sangrias",
        icon: HandCoins,
        papeis: ["admin", "financeiro", "coordenador", "gerente", "usuario"],
        descricao: "A loja lança o dinheiro do caixa depositado no banco, com o comprovante.",
      },
      {
        label: "Comprovantes de venda",
        href: "/comprovantes",
        icon: Receipt,
        papeis: ["admin", "financeiro", "contador", "coordenador", "gerente", "usuario"],
        descricao: "Vendas no convênio e no crediário com o comprovante assinado: a loja cadastra, o financeiro pesquisa e baixa.",
      },
      {
        label: "Filiais",
        href: "/filiais",
        icon: Building2,
        papeis: ["admin", "rh", "ti", "financeiro", "coordenador", "gerente"],
        descricao: "Empresas, filiais e departamentos.",
      },
      {
        label: "Relatórios",
        href: "/relatorios",
        icon: ChartColumn,
        papeis: ["admin", "rh", "financeiro", "gerente"],
        descricao: "Consolidados por filial e período.",
      },
    ],
  },
  {
    titulo: "Coordenação Regional",
    descricao: "Checklist das visitas às lojas e ranking das mais bem avaliadas.",
    icone: ClipboardCheck,
    itens: [
      {
        label: "Checklist da loja",
        href: "/coordenacao",
        icon: ClipboardCheck,
        papeis: ["admin", "coordenador", "gerente"],
        descricao: "Check-list do coordenador regional na visita: notas de 0 a 5 estrelas, direcionamentos e acordos; o gerente confirma.",
      },
      {
        label: "Ranking das lojas",
        href: "/coordenacao/ranking",
        icon: Trophy,
        papeis: ["admin", "coordenador"],
        descricao: "Lojas mais bem avaliadas nos checklists, por regional (Sul, Serra, Oeste…), com o ponto fraco de cada uma.",
      },
    ],
  },
  {
    titulo: "Auditoria de lojas",
    descricao: "Checklist das normas das farmácias, auditoria de precificação (etiqueta × sistema) e contagem do estoque pela câmera do celular, com relatório por regional ou filial.",
    icone: ListChecks,
    itens: [
      {
        label: "Checklist de auditoria",
        href: "/auditoria",
        icon: ListChecks,
        papeis: ["admin", "financeiro", "coordenador", "gerente"],
        descricao: "Verificação do cumprimento das normas das farmácias: Sim, Não, Regular ou Não utilizar em cada item, com impressão no formato do papel.",
      },
      {
        label: "Auditoria de precificação",
        href: "/auditoria/precificacao",
        icon: Tags,
        papeis: ["admin", "financeiro", "coordenador", "gerente"],
        descricao: "Preço da etiqueta × valor no sistema pelo código reduzido; lança as divergências e gera o relatório semanal por regional ou filial.",
      },
      {
        label: "Auditoria de estoque",
        href: "/auditoria/estoque",
        icon: ScanBarcode,
        papeis: ["admin", "financeiro", "coordenador", "gerente"],
        descricao: "Contagem do estoque da loja com o código de barras pela câmera do celular, contra o estoque da Trier: faltas, sobras, recontagem e relatório.",
      },
      {
        // a contagem abre para quem entrou com o código da auditoria (qualquer perfil); quem vê o quê é o banco que decide
        label: "Contagem de estoque",
        href: "/auditoria/estoque/contagem",
        icon: ScanBarcode,
        descricao: "Tela de contagem de quem entrou numa auditoria de estoque pelo código ou pelo QR Code.",
        oculto: true,
      },
      {
        label: "Base de preços",
        href: "/auditoria/precos",
        icon: FileSpreadsheet,
        papeis: ["admin", "financeiro"],
        descricao: "Planilha de produtos do Trier (código reduzido, descrição e preço de venda) usada pela auditoria de precificação.",
      },
    ],
  },
  {
    titulo: "Comercial",
    descricao: "Painel de vendas, projeção do mês e venda de cada loja.",
    icone: TrendingUp,
    itens: [
      {
        label: "Painel de vendas",
        href: "/vendas",
        icon: ChartColumn,
        papeis: ["admin", "financeiro", "coordenador", "gerente"],
        descricao: "Venda do ano, do mês e de ontem, por regional, genéricos + similares, alta rentabilidade (G113), CMV e projeção do mês.",
      },
      {
        label: "Painel da TV",
        href: "/tv",
        icon: Tv,
        papeis: ["admin", "financeiro", "coordenador", "gerente"],
        descricao: "Tela cheia para a TV da loja ou do escritório: venda de hoje, meta do dia e do mês e o ranking de vendedores ou de lojas. Atualiza sozinha.",
      },
      {
        label: "Venda por filial",
        href: "/vendas/filiais",
        icon: Trophy,
        papeis: ["admin", "financeiro", "coordenador"],
        descricao: "Ranking das lojas no mês ou nos dias escolhidos: venda, atendimentos, ticket, unidades, Fortvigor, alta rentabilidade, gen+sim e CMV.",
      },
      {
        label: "Resultado por vendedor",
        href: "/vendas/filiais/vendedores",
        icon: Users,
        papeis: ["admin", "financeiro", "coordenador", "gerente"],
        // quem teve a Venda por filial liberada à parte continua abrindo os vendedores dela
        dentroDe: "/vendas/filiais",
        descricao: "Resultado de cada colaborador da loja no mês ou nos dias escolhidos: venda, atendimentos, ticket, alta rentabilidade, gen+sim, CRM e CMV.",
      },
      {
        label: "Televendas",
        href: "/vendas/televendas",
        icon: Headset,
        papeis: ["admin", "financeiro"],
        descricao: "Venda da equipe de tele-vendas como uma loja à parte: ranking dos vendedores, equipes (Criciúma, Concórdia, Lages) e onde a venda foi lançada.",
      },
      {
        label: "Indicadores (Click)",
        href: "/vendas/indicadores",
        icon: Gauge,
        papeis: ["admin", "financeiro", "coordenador", "gerente"],
        descricao: "Como o painel da NGV, com os números do Click: venda, clientes, ticket, margem, aproveitamento e desconto (contra o mês anterior e o ano passado), evolução de 24 meses, lojas, mix por linha e estoque (cobertura, excesso, falta).",
      },
      {
        label: "CRM (fidelização)",
        href: "/vendas/crm",
        icon: HeartHandshake,
        papeis: ["admin", "financeiro", "coordenador", "gerente"],
        descricao: "Índice de fidelização do Bunker por loja e, dentro da loja, por vendedor: vendas com cliente identificado ÷ vendas.",
      },
      {
        label: "Micromarketing",
        href: "/micromarketing",
        icon: MapPinned,
        papeis: ["admin", "marketing", "coordenador", "gerente"],
        descricao: "Empresas em volta de cada loja (Google, no raio de 1 km), visitas com foto, contato e GPS, funil até o convênio e a meta do mês de visitas e convênios.",
      },
      {
        label: "Cartazes e etiquetas",
        href: "/cartazes",
        icon: Megaphone,
        papeis: ["admin", "marketing", "coordenador", "gerente"],
        descricao: "Cartaz A4, A5 ou A6 e etiqueta de gôndola no visual dos encartes: bipe o produto, busque na base de preços (ou no Trier) ou digite. Medicamento segue a RDC 96/2008 da ANVISA (com receita só etiqueta; sem receita com registro e advertência).",
      },
      {
        label: "Metas",
        href: "/vendas/metas",
        icon: Goal,
        papeis: ["admin", "financeiro", "coordenador"],
        descricao: "Meta do mês por filial, para o televendas e por vendedor, com o realizado e o % atingido.",
      },
      {
        label: "Minhas vendas",
        href: ROTA_MINHAS_VENDAS,
        icon: BadgeDollarSign,
        papeis: ["admin"],
        descricao: "Só a sua venda: do dia, do mês, por filial, grupos de produtos e a sua meta. Aparece para o vendedor ligado ao código dele no Trier.",
      },
      {
        label: "Acesso dos vendedores",
        href: "/vendas/vendedores",
        icon: UserCheck,
        papeis: ["admin"],
        descricao: "Liga o código de cada vendedor do Trier ao funcionário: ligado, ele entra com o login dele e vê só a própria venda.",
      },
    ],
  },
  {
    titulo: "Compras",
    descricao: "Pré-pedidos do Trier cruzados com as notas de entrada: o que chegou, o que falta e o que veio a mais.",
    icone: ShoppingCart,
    itens: [
      {
        label: "Pedidos × notas",
        href: "/compras",
        icon: PackageCheck,
        papeis: ["admin", "compras"],
        descricao: "Cada pré-pedido do Trier cruzado com as notas de entrada da filial, produto a produto.",
      },
      {
        label: "Agenda de compras",
        href: "/compras/agenda",
        icon: CalendarClock,
        papeis: ["admin", "compras"],
        descricao: "Quando comprar de cada fabricante e quanto: atrasadas, hoje e próximos dias, com o pedido sugerido por loja (foto do Click).",
      },
      {
        label: "Notas de entrada",
        href: "/compras/notas",
        icon: ReceiptText,
        papeis: ["admin", "compras"],
        descricao: "Notas lidas do espelho do Trier, com os itens de cada uma.",
      },
      {
        label: "Importar pedidos e notas",
        href: "/compras/importar",
        icon: Upload,
        papeis: ["admin", "compras"],
        descricao: "Sobe os pré-pedidos (Excel do Trier) e o espelho das notas de entrada (PDF do Trier).",
      },
    ],
  },
  {
    titulo: "Manutenção",
    descricao: "Fila de manutenção das lojas: elétrica, ar-condicionado, geladeira, fachada e reparos.",
    icone: Wrench,
    itens: [
      {
        label: "Painel de Manutenção",
        href: ROTA_MANUTENCAO,
        icon: Wrench,
        // cargo Manutenção e administradores; o subcargo "Equipe de manutenção" entra pela sessão (telasExtras)
        papeis: ["admin", "manutencao"],
        descricao: "Em aberto, urgentes, aguardando, resolvidos e a fila por prioridade.",
      },
    ],
  },
  {
    titulo: "TI",
    descricao: "Fila de TI, equipamentos das lojas e pedidos de acesso.",
    icone: MonitorCog,
    itens: [
      {
        label: "Painel de TI",
        href: "/ti",
        icon: MonitorCog,
        papeis: ["admin", "ti"],
        descricao: "Fila de TI, ativos e acessos.",
      },
      {
        label: "Equipamentos",
        href: "/ti/ativos",
        icon: Laptop,
        papeis: ["admin", "ti"],
        descricao: "Inventário por loja, patrimônio, histórico e etiqueta com QR Code.",
      },
      {
        label: "Solicitar acesso",
        href: "/ti/acessos",
        icon: MonitorCog,
        descricao: "Pedir acesso a um sistema (vira chamado de TI).",
        oculto: true,
      },
    ],
  },
  {
    titulo: "Financeiro",
    descricao: "Lançamentos, caixa contábil, DRE, orçamento, fluxo de caixa e diferença de caixa.",
    icone: Wallet,
    itens: [
      {
        label: "Visão geral",
        href: "/financeiro",
        icon: ChartColumn,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Receitas, despesas e resultado por grupo e unidade.",
      },
      {
        label: "Lançamentos",
        href: "/financeiro/lancamentos",
        icon: Wallet,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Entradas e saídas realizadas por unidade.",
      },
      {
        label: "Conferência de sangrias",
        href: "/financeiro/sangrias",
        icon: ClipboardCheck,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "O financeiro confere com o extrato as sangrias lançadas pelas lojas.",
      },
      {
        label: "Conferência de comprovantes",
        href: "/financeiro/comprovantes",
        icon: ReceiptText,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "O financeiro confere os comprovantes de venda no convênio e no crediário enviados pelas lojas.",
      },
      {
        label: "Retiradas de caixa",
        href: "/financeiro/retiradas",
        icon: ArrowLeftRight,
        papeis: ["admin", "financeiro"],
        descricao: "Dinheiro retirado dos caixas (Trier) × depósitos declarados nas sangrias, por loja.",
      },
      {
        label: "Carteira",
        href: "/financeiro/carteira",
        icon: Landmark,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Contas bancárias, aplicações, caixas e cofres da empresa.",
      },
      {
        label: "Categorias",
        href: "/financeiro/categorias",
        icon: ScrollText,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Plano de categorias e molde do caixa contábil.",
      },
      {
        label: "Importar do Omie",
        href: "/financeiro/importar",
        icon: FolderOpen,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Relatórios do Omie em Excel viram lançamentos realizados por unidade.",
      },
      {
        label: "DRE",
        href: "/financeiro/dre",
        icon: ScrollText,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "DRE contábil por filial (planilha do contador): resultado do mês e acumulado, ranking e indicadores.",
      },
      {
        label: "Caixa contábil",
        href: "/financeiro/caixa-contabil",
        icon: ChartColumn,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Demonstrativo contábil por grupo/unidade e mês, com ajustes do contador e caixa; ranking de lojas, resumo por loja e comparativo mês a mês.",
      },
      {
        label: "Orçamento",
        href: "/financeiro/orcamento",
        icon: Wallet,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Orçado × realizado por categoria e mês.",
      },
      {
        label: "Caixa",
        href: "/financeiro/caixa",
        icon: Wallet,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Fluxo diário (foto do dia), mensal (provisão × realizado) e semanal.",
      },
      {
        label: "Fluxo de caixa",
        href: "/financeiro/fluxo-caixa",
        icon: ChartColumn,
        papeis: ["admin", "financeiro"],
        descricao: "A receber (previsão) × a pagar (Omie) por dia, semana e mês, previsão de cartão, motivos e anotações. Dá para compartilhar com outras pessoas.",
      },
      {
        label: "Diferença de caixa",
        href: "/financeiro/diferenca-caixa",
        icon: Banknote,
        papeis: ["admin", "financeiro"],
        descricao: "Declarado × movimentado de cada caixa (Trier): tolerância, quebras, justificativas e desconto na folha.",
      },
      {
        label: "Inadimplência",
        href: "/financeiro/analise",
        icon: ChartColumn,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Inadimplência de crediário e convênio por mês.",
      },
      {
        label: "Migrar sistema anterior",
        href: "/financeiro/migrar",
        icon: FolderOpen,
        papeis: ["admin"],
        descricao: "Traz o fluxo de caixa antigo (SQLite) para dentro do sistema.",
        oculto: true,
      },
    ],
  },
  {
    titulo: "DDA x Trier",
    descricao: "DDA do Itaú × contas a pagar do Trier, pendências, de-para e envios ao Omie.",
    icone: Scale,
    itens: [
      {
        label: "Painel",
        href: "/conciliacao",
        icon: Scale,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "DDA do Itaú × contas a pagar do Trier: resultado, pendências e envios ao Omie.",
      },
      {
        label: "Arquivos",
        href: "/conciliacao/arquivos",
        icon: FolderOpen,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Arquivos do banco (.RET, planilha do portal) e relatórios do Trier.",
      },
      {
        label: "Pendências",
        href: "/conciliacao/pendencias",
        icon: ClipboardList,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Divergências a tratar, com prioridade, responsável e histórico.",
      },
      {
        label: "De-para",
        href: "/conciliacao/de-para",
        icon: ArrowLeftRight,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Boleto em nome de terceiro → fornecedor real; correspondências aprendidas.",
      },
      {
        label: "Regras automáticas",
        href: "/conciliacao/regras",
        icon: Workflow,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Nome contém CLARO → categoria Telefonia: categoria e departamento da Omie e pendências tratadas sozinhas.",
      },
      {
        label: "Omie",
        href: "/conciliacao/omie",
        icon: Send,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Envios ao Omie (planilha e API), configuração e desfazer.",
      },
      {
        label: "Fornecedores",
        href: "/conciliacao/fornecedores",
        icon: Store,
        papeis: ["admin", "financeiro", "contador"],
        descricao: "Ficha por fornecedor (raiz do CNPJ): histórico de boletos, faixa normal de valores, bancos e anomalias.",
      },
    ],
  },
  // "Conciliação GI" saiu do menu em 19/11/2026 (Luiz: "não vamos usar mais"). Telas desligadas em
  // app/(app)/conciliacao-gi/layout.tsx; tabelas gi_conc_* e arquivos continuam guardados no banco.
  {
    titulo: "Automações",
    descricao: "Robôs que buscam os relatórios do Trier e o agente do Itaú.",
    icone: Bot,
    itens: [
      {
        label: "Robôs e agente",
        href: "/conciliacao/robos",
        icon: Bot,
        papeis: ["admin", "financeiro"],
        descricao: "Busca automática do relatório do Trier e agente que envia os .RET do Itaú Mailbox.",
      },
      {
        label: "Robô de vendas",
        href: "/vendas/robo",
        icon: Bot,
        papeis: ["admin"],
        descricao: "Busca no Trier os relatórios de vendas de todas as filiais (toda madrugada ou na hora).",
      },
    ],
  },
  {
    titulo: "Administração",
    descricao: "Usuários, permissões, pedidos de acesso, auditoria e integrações.",
    icone: ShieldCheck,
    itens: [
      {
        label: "Usuários",
        href: "/configuracoes/usuarios",
        icon: UserCog,
        papeis: ["admin"],
        descricao: "Usuários do sistema, papéis e filiais.",
      },
      {
        label: "Pedidos de acesso",
        href: "/configuracoes/acessos",
        icon: LockOpen,
        papeis: ["admin"],
        descricao: "Quem pediu acesso a uma tela que o perfil não libera.",
      },
      {
        label: "Permissões",
        href: "/configuracoes/permissoes",
        icon: ShieldCheck,
        papeis: ["admin"],
        descricao: "Matriz de acesso por papel.",
      },
      {
        label: "Auditoria",
        href: "/configuracoes/auditoria",
        icon: ScrollText,
        papeis: ["admin"],
        descricao: "Histórico de alterações no sistema.",
      },
      {
        label: "Integrações",
        href: "/configuracoes/integracoes",
        icon: KeyRound,
        papeis: ["admin"],
        descricao: "Chaves do Trier e da Omie, agente do Itaú, convite por e-mail e o que mais precisa ser configurado.",
      },
      {
        label: "Saúde das integrações",
        href: "/configuracoes/saude",
        icon: HeartPulse,
        papeis: ["admin", "ti"],
        descricao: "O que está funcionando, parado ou atrasado: Itaú, Trier, Omie, Click, Bunker e WhatsApp.",
      },
      {
        label: "Conferência dos dados",
        href: "/configuracoes/conferencia",
        icon: ListChecks,
        papeis: ["admin"],
        descricao: "Compara os números entre os módulos e aponta cadastro incompleto, repetido ou sem ligação.",
      },
      {
        label: "Recursos",
        href: "/configuracoes/recursos",
        icon: ToggleRight,
        papeis: ["admin"],
        descricao: "Liga e desliga o que já está pronto e espera uma decisão da empresa.",
      },
    ],
  },
];

const TODOS_ITENS = NAV.flatMap((g) => g.itens);

function casaRota(item: NavItem, pathname: string) {
  return pathname === item.href || pathname.startsWith(item.href + "/");
}

export function podeVerItem(item: NavItem, papel: AppRole) {
  // login do relógio da filial: nenhum item do menu (só a tela /relogio)
  if (papel === "relogio") return false;
  // diretor de compras: só as telas que o administrador marcou para ele (acesso_telas, que entram como `extras`)
  if (papel === "diretor_compras") return false;
  // líder de loja vê as mesmas telas do gerente
  return !item.papeis || item.papeis.includes(papelEfetivo(papel));
}

/** Papel cujas telas são escolhidas uma a uma pelo administrador (e que só vê os dados, sem alterar). */
export const PAPEL_TELAS_ESCOLHIDAS: AppRole = "diretor_compras";

/**
 * Telas que o administrador pode marcar para o diretor de compras, por grupo do menu. Ficam de fora as ocultas e as só
 * de administrador (usuários, permissões, integrações, robôs): os dados delas são só do administrador.
 */
export const TELAS_ESCOLHIVEIS: { titulo: string; itens: { href: string; label: string }[] }[] = NAV.map((g) => ({
  titulo: g.titulo ?? "Geral",
  itens: g.itens.filter((i) => !i.oculto && !(i.papeis && i.papeis.every((p) => p === "admin"))).map((i) => ({ href: i.href, label: i.label })),
})).filter((g) => g.itens.length > 0);

const ROTAS_ESCOLHIVEIS = new Set(TELAS_ESCOLHIVEIS.flatMap((g) => g.itens.map((i) => i.href)));
/** Só as rotas que existem na lista de telas escolhíveis (o resto do formulário é ignorado). */
export const filtrarTelasEscolhiveis = (rotas: readonly unknown[]) => [...new Set(rotas.filter((r): r is string => typeof r === "string" && ROTAS_ESCOLHIVEIS.has(r)))].sort();

/**
 * Papéis cujos dados o diretor de compras pode LER, a partir das telas marcadas: os papéis que abrem cada tela (sem o
 * administrador) + compras, que é a área dele. No banco (private.tem_papel) vale só em consulta: nada de alterar.
 */
export function papeisDeLeitura(rotas: readonly string[]): string[] {
  const papeis = new Set<string>(["compras"]);
  for (const i of TODOS_ITENS) if (rotas.includes(i.href)) for (const p of i.papeis ?? []) if (p !== "admin") papeis.add(p);
  return [...papeis].sort();
}

/** Grupos do menu que mudaram de nome: o bloqueio guardado com o nome antigo continua valendo. */
const NOMES_ANTIGOS: Record<string, string> = { "Conciliação Bancária": "DDA x Trier" };
export const normalizarBloqueios = (lista: readonly string[] | null | undefined) => [...new Set((lista ?? []).map((m) => NOMES_ANTIGOS[m] ?? m))];

/** Grupos do menu que dá para bloquear por pessoa (profiles.modulos_bloqueados guarda o título do grupo). */
export const MODULOS_BLOQUEAVEIS = NAV.flatMap((g) => (g.titulo ? [g.titulo] : []));

/** Menu filtrado pelo papel (sem itens ocultos); grupos que ficam vazios somem. `bloqueios` = grupos tirados da pessoa. */
export function navParaPapel(papel: AppRole, extras: readonly string[] = [], bloqueios: readonly string[] = []): NavGrupo[] {
  return NAV.filter((g) => !g.titulo || !bloqueios.includes(g.titulo))
    .map((g) => ({ ...g, itens: g.itens.filter((i) => !i.oculto && (podeVerItem(i, papel) || extras.includes(i.href))) }))
    .filter((g) => g.itens.length > 0);
}

/** Telas para a busca rápida: as do menu e as abas de outras telas (dentroDe) que a pessoa abre. */
export function telasDaBusca(papel: AppRole, extras: readonly string[] = [], bloqueios: readonly string[] = []): NavGrupo[] {
  return NAV.filter((g) => !g.titulo || !bloqueios.includes(g.titulo))
    .map((g) => ({ ...g, itens: g.itens.filter((i) => (!i.oculto || i.dentroDe) && podeAcessar(papel, i.href, extras, bloqueios)) }))
    .filter((g) => g.itens.length > 0);
}

/** Tela do menu que fica marcada na rota: a de fora, quando a rota é aba de outra tela. */
export function telaDoMenu(pathname: string): string | undefined {
  const item = itemDaRota(pathname);
  return item?.oculto ? item.dentroDe : undefined;
}

/** Item do menu que corresponde à rota (prefixo mais específico). */
export function itemDaRota(pathname: string): NavItem | undefined {
  return TODOS_ITENS.filter((i) => casaRota(i, pathname)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
}

/** Grupo do item mais específico: /vendas/robo é Automações, não Comercial. */
export function grupoDaRota(pathname: string): NavGrupo | undefined {
  const item = itemDaRota(pathname);
  return item && NAV.find((g) => g.itens.includes(item));
}

/**
 * O módulo desta tela está bloqueado para a pessoa? Para as telas que juntam dados de vários módulos (Painel geral,
 * Relatórios, ficha da filial): o bloqueio fecha a tela do módulo e também tira os dados dele das outras.
 */
export const moduloBloqueado = (pathname: string, bloqueios: readonly string[]) => bloqueios.includes(grupoDaRota(pathname)?.titulo ?? "");

/** Primeira tela do grupo que a pessoa pode abrir; sem nenhuma, undefined (não vira link). */
export function inicioDoGrupo(titulo: string | undefined, papel: AppRole, extras: readonly string[] = [], bloqueios: readonly string[] = []): string | undefined {
  if (!titulo) return undefined;
  return navParaPapel(papel, extras, bloqueios).find((g) => g.titulo === titulo)?.itens[0]?.href;
}

/** Telas sem item no menu que abrem para qualquer pessoa logada. Tela nova precisa de um item no NAV (pode ser oculto): sem ele, ninguém abre. */
export const TELAS_LIVRES = ["/portal", "/sem-acesso"];

/** Autorização de rota derivada do menu. */
/** `extras` = telas liberadas para a pessoa além do papel (acesso_telas, ex.: Fluxo de caixa compartilhado). */
/** `bloqueios` = grupos do menu tirados da pessoa (profiles.modulos_bloqueados): valem mesmo para administrador. */
export function podeAcessar(papel: AppRole, pathname: string, extras: readonly string[] = [], bloqueios: readonly string[] = []): boolean {
  if (papel === "relogio") return pathname === "/relogio";
  const item = itemDaRota(pathname);
  if (!item) return TELAS_LIVRES.includes(pathname);
  // o grupo do item mais específico (/vendas/robo é Automações, não Comercial)
  if (bloqueios.length && bloqueios.includes(NAV.find((g) => g.itens.includes(item))?.titulo ?? "")) return false;
  // aba de outra tela: quem teve a tela de fora liberada abre as abas dela também
  return podeVerItem(item, papel) || extras.includes(item.href) || (!!item.dentroDe && extras.includes(item.dentroDe));
}
