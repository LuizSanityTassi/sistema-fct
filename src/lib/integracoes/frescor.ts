// De quando são os dados que a tela mostra. Módulo puro (servidor e navegador).
import { ROTINAS, type DefinicaoRotina, type Rotina } from "@/lib/robos/rotinas";
import { diaBrasil, hojeBrasil } from "@/lib/validacao/datas";

/** Robô que alimenta a tela, ou "retorno": os arquivos do banco (só aparecem quando estão parados). */
export type Fonte = Extract<Rotina, "caixa-omie" | "caixa-trier" | "click-indicadores" | "compras-trier" | "conciliacao" | "crm-bunker" | "pagar-omie" | "retiradas-trier" | "vendas-hoje" | "vendas-trier"> | "retorno";

/** Linha de dados_atualizacao() (migração 0378). */
export type LinhaAtualizacao = { fonte: string; em: string | null; parado_desde: string | null };
export type Frescor = { nome: string; texto: string; velho: boolean };

const HORA = 3_600_000;
const partes = (iso: string) => {
  const [dia, hora] = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)).split(", ");
  return { dia, hora: hora.replace(":", "h") };
};

/** "hoje às 09h30", "ontem às 23h50", "há 5 dias (18/12 às 16h24)", pelo calendário de São Paulo. */
export function quandoAtualizou(iso: string, agora: Date): string {
  const { dia, hora } = partes(iso);
  const dias = Math.round((Date.parse(`${hojeBrasil(agora)}T12:00:00Z`) - Date.parse(`${diaBrasil(iso)}T12:00:00Z`)) / (24 * HORA));
  if (dias <= 0) return `hoje às ${hora}`;
  if (dias === 1) return `ontem às ${hora}`;
  return `há ${dias} dias (${dia} às ${hora})`;
}

const ehRotinaDaTela = (f: string): f is Rotina => Object.hasOwn(ROTINAS, f);

export function descreverFrescor(l: LinhaAtualizacao, agora: Date): Frescor {
  if (!ehRotinaDaTela(l.fonte)) return { nome: l.fonte, texto: `sem arquivo novo; aviso aberto ${l.parado_desde ? quandoAtualizou(l.parado_desde, agora) : "agora"}`, velho: true };
  const def: DefinicaoRotina = ROTINAS[l.fonte];
  if (!l.em) return { nome: def.nome, texto: "ainda sem dado gravado", velho: true };
  const quando = quandoAtualizou(l.em, agora);
  const atrasado = (agora.getTime() - Date.parse(l.em)) / HORA > (def.maximoDadoHoras ?? def.maximoHoras);
  if (atrasado) return { nome: def.nome, texto: `última atualização ${quando}`, velho: true };
  if (l.parado_desde) return { nome: def.nome, texto: `a busca está com falha; o último dado válido é de ${quando}`, velho: true };
  if (l.fonte === "vendas-hoje" && quando.startsWith("hoje")) return { nome: def.nome, texto: `dados parciais do dia, atualizados ${quando}`, velho: false };
  return { nome: def.nome, texto: `atualizado ${quando}`, velho: false };
}

/** De onde vêm os números do painel geral, só das telas que a pessoa abre. */
export function fontesDoPainel(pode: (href: string) => boolean): Fonte[] {
  const f: Fonte[] = [];
  if (pode("/vendas")) f.push("vendas-hoje");
  if (pode("/financeiro/diferenca-caixa")) f.push("caixa-trier");
  if (pode("/conciliacao")) f.push("conciliacao", "retorno");
  return f;
}
