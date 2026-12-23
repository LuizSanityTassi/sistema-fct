// O que a conferência dos dados confere, em palavras de quem usa. As contas ficam no banco (conferencia_dados_rodar, migração 0384);
// um teste garante que as duas listas têm as mesmas chaves.
import type { Json } from "@/lib/supabase/types";

export const GRUPOS = {
  numeros: "Números que têm de ser iguais",
  metade: "Processamento pela metade",
  repetidos: "Possíveis repetidos",
  cadastro: "Cadastro que não fecha",
  ligacao: "Registro sem ligação",
  filiais: "Filial sem configuração",
} as const;
export type GrupoConferencia = keyof typeof GRUPOS;

type Regra = {
  grupo: GrupoConferencia;
  nome: string;
  /** O que foi comparado e em que período. */
  confere: string;
  fazer: string;
  tela: string;
  /** Merece aviso na Central de Pendências: número errado na tela ou acesso que já devia ter acabado. */
  grave?: boolean;
};

export const REGRAS = {
  venda_loja_vendedor: { grupo: "numeros", nome: "Venda da loja × soma dos vendedores", confere: "Cada loja e dia, nos últimos 35 dias.", fazer: "Buscar o dia de novo em Robô de vendas.", tela: "/vendas/robo", grave: true },
  venda_loja_grupo: { grupo: "numeros", nome: "Venda da loja × soma dos grupos de produto", confere: "Cada loja e dia, nos últimos 35 dias.", fazer: "Buscar o dia de novo em Robô de vendas.", tela: "/vendas/robo", grave: true },
  omie_dia_lancamentos: { grupo: "numeros", nome: "Pago e recebido do dia × lançamentos do Omie", confere: "Cada empresa e dia, nos últimos 120 dias.", fazer: "O robô relê os dias recentes à noite. Se continuar no dia seguinte, avisar a TI.", tela: "/financeiro/caixa", grave: true },
  compra_itens: { grupo: "numeros", nome: "Itens de pedidos e notas de compra", confere: "O total de itens gravado × os itens que entraram, nos últimos 60 dias.", fazer: "Importar de novo o pedido ou a nota.", tela: "/compras/importar", grave: true },
  caixa_nao_lido: { grupo: "metade", nome: "Caixa do Trier que não foi lido", confere: "Loja e dia que terminaram com erro, nos últimos 30 dias.", fazer: "Buscar o dia de novo em Quebras de caixa.", tela: "/financeiro/diferenca-caixa" },
  conciliacao_vazia: { grupo: "metade", nome: "Conciliação sem nenhuma conta", confere: "Todas as conciliações DDA × Trier.", fazer: "Abrir a conciliação e rodar de novo com os arquivos certos.", tela: "/conciliacao" },
  cpf_repetido: { grupo: "repetidos", nome: "Mesmo CPF em dois cadastros", confere: "Funcionários não desligados.", fazer: "O RH confere qual cadastro vale.", tela: "/rh/funcionarios" },
  ponto_repetido: { grupo: "repetidos", nome: "Duas marcações no mesmo minuto", confere: "Marcações válidas dos últimos 60 dias.", fazer: "O RH confere no espelho. A marcação original não é apagada.", tela: "/ponto/filial" },
  sangria_repetida: { grupo: "repetidos", nome: "Sangria de mesma loja, dia e valor", confere: "Sangrias não canceladas.", fazer: "Conferir se foram duas retiradas ou um lançamento repetido.", tela: "/financeiro/sangrias" },
  lancamento_repetido: { grupo: "repetidos", nome: "Lançamento financeiro idêntico", confere: "Mesma filial, categoria, data, valor e descrição.", fazer: "O Financeiro confere: pode ser repetido ou duas contas iguais de verdade.", tela: "/financeiro/lancamentos" },
  login_de_desligado: { grupo: "cadastro", nome: "Login ativo de quem foi desligado", confere: "Contas do portal ligadas a funcionário desligado.", fazer: "Desativar a conta em Usuários.", tela: "/configuracoes/usuarios", grave: true },
  funcionario_sem_cpf: { grupo: "cadastro", nome: "Funcionário sem CPF válido", confere: "Funcionários não desligados sem os 11 números.", fazer: "O RH completa a ficha.", tela: "/rh/funcionarios" },
  funcionario_filial_inativa: { grupo: "cadastro", nome: "Funcionário em filial inativa", confere: "Funcionários não desligados.", fazer: "O RH muda a filial na ficha.", tela: "/rh/funcionarios" },
  jornada_sobreposta: { grupo: "cadastro", nome: "Duas jornadas no mesmo período", confere: "Funcionários não desligados.", fazer: "O RH encerra a jornada antiga.", tela: "/ponto/equipe" },
  compra_sem_filial: { grupo: "ligacao", nome: "Compra de filial que não está no cadastro", confere: "Notas e pedidos dos últimos 60 dias.", fazer: "Se a unidade existe, cadastrar em Filiais. Centro de distribuição pode ficar assim.", tela: "/compras/notas" },
  boleto_sem_filial: { grupo: "ligacao", nome: "Boleto a vencer sem filial", confere: "Pendências abertas do DDA que o arquivo do banco não liga a uma loja.", fazer: "Identificar a loja pelo fornecedor e decidir a pendência.", tela: "/conciliacao/pendencias" },
  filial_sem_cnpj: { grupo: "filiais", nome: "Loja sem CNPJ", confere: "Lojas ativas. Sem o CNPJ, o arquivo do banco não acha a loja.", fazer: "Completar a ficha da filial.", tela: "/filiais" },
  filial_sem_responsavel: { grupo: "filiais", nome: "Loja sem responsável", confere: "Lojas ativas que venderam nos últimos 7 dias.", fazer: "Informar o responsável na ficha da filial.", tela: "/filiais" },
  filial_sem_meta: { grupo: "filiais", nome: "Loja sem meta neste mês", confere: "Lojas ativas que venderam nos últimos 7 dias.", fazer: "Cadastrar em Metas.", tela: "/vendas/metas" },
  filial_sem_venda: { grupo: "filiais", nome: "Loja ativa sem venda no portal", confere: "Lojas ativas sem nenhuma venda nos últimos 7 dias.", fazer: "Se a loja fechou, marcar como inativa. Se vende por outro sistema, pode ficar assim.", tela: "/filiais" },
} as const satisfies Record<string, Regra>;
export type ChaveConferencia = keyof typeof REGRAS;

/** `quantidade` null = a conta falhou: não é zero. */
export type ItemConferencia = { chave: ChaveConferencia; quantidade: number | null; exemplos: string[] };

/** Lê o retrato gravado. O que esta versão conhece e o retrato não traz também aparece como não conferido. */
export function lerRetrato(itens: Json): ItemConferencia[] {
  const lista = Array.isArray(itens) ? itens : [];
  return (Object.keys(REGRAS) as ChaveConferencia[]).map((chave) => {
    const i = lista.find((x) => x && typeof x === "object" && !Array.isArray(x) && x.chave === chave) as Record<string, Json | undefined> | undefined;
    return {
      chave,
      quantidade: typeof i?.quantidade === "number" ? i.quantidade : null,
      exemplos: Array.isArray(i?.exemplos) ? i.exemplos.filter((e): e is string => typeof e === "string") : [],
    };
  });
}

export const achados = (itens: ItemConferencia[]) => itens.filter((i) => i.quantidade !== null && i.quantidade > 0);
export const naoConferidos = (itens: ItemConferencia[]) => itens.filter((i) => i.quantidade === null);
export const regraDe = (chave: ChaveConferencia): Regra => REGRAS[chave];
export const graves = (itens: ItemConferencia[]) => achados(itens).filter((i) => regraDe(i.chave).grave);
