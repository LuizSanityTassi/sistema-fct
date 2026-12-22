"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ResultadoAcao } from "@/components/form/usar-acao";
import { receberArquivos } from "@/lib/arquivos/receber";
import { erroDoArquivo } from "@/lib/arquivos/regras";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { ehUuid } from "@/lib/data/filiais";
import { listarUnidadesFinanceiro } from "@/lib/data/financeiro";
import { MAX_PLANILHAS_OMIE, PLANILHA_OMIE } from "@/lib/financeiro/arquivos";
import { Recado, recadoDe } from "@/lib/financeiro/erros";
import { analisarImportacao, executarImportacao, desfazerLote, lerPlanilhaOmie, type Analise, type LeituraArquivo, type ResolverUnidade } from "@/lib/financeiro/importacao-omie";
import { PAPEIS_FINANCEIRO, PAPEIS_LANCAR } from "@/lib/financeiro/permissoes";
import { unidadeDestino } from "@/lib/financeiro/terceiras";
import { createClient } from "@/lib/supabase/server";
import { ehData, ehMes, hojeBrasil } from "@/lib/validacao/datas";

export type AmostraItem = { unidade: string; tipo: string; grupo: string; categoria: string; valor: number; data: string; situacao: string };
export type EstadoImportacao = {
  erro?: string;
  leituras?: LeituraArquivo[];
  analise?: Omit<Analise, "itens"> & { amostra: AmostraItem[]; porSituacao: Record<string, number> };
  /** "importar novo mês": meses que o arquivo trazia e quantas linhas de outros meses ficaram de fora */
  meses?: { mes: string; qtd: number }[];
  foraDoMes?: number;
};

/** Telas que usam esta importação e para onde ela volta depois de gravar. */
const ROTA = "/financeiro/importar";
const VOLTAS = new Set([ROTA, "/financeiro/caixa-contabil/importar"]);

const ESPECIAIS: Record<string, string> = { TERCEIRIZADAS: "TERC", TELEVENDAS: "TLV", "423 - ADMINISTRATIVO 20-82": "F423" };

function texto(fd: FormData, nome: string) {
  const v = fd.get(nome);
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

/**
 * Unidade pelo texto do Omie: CNPJ → código Fxxx → nomes especiais. O CNPJ vale para TODAS as unidades, inclusive as
 * de código sem número (terceirizadas como CIRLEI, JERIVA, RFA, ELEGANCE e a TRIO), que o departamento do Omie traz
 * pelo CNPJ.
 */
async function montarResolvedor(): Promise<{ resolver: ResolverUnidade; rotulo: Map<string, string> }> {
  const supabase = await createClient();
  const [{ data: comCnpj, error }, unidades] = await Promise.all([supabase.from("branches").select("id, cnpj, codigo").not("cnpj", "is", null), listarUnidadesFinanceiro()]);
  if (error) throw new Error(error.message);
  const idTerc = unidades.find((u) => u.codigo.toUpperCase() === "TERC")?.id;
  const porCodigo = new Map(unidades.map((u) => [u.codigo.toUpperCase(), u]));
  // a unidade de cada código (terceirizadas caem na TERC; ver lib/financeiro/terceiras)
  const idDoCodigo = (c: string) => {
    const u = porCodigo.get(c);
    return u ? unidadeDestino(u.codigo, u.id, idTerc) : null;
  };
  const porCnpj = new Map<string, string>();
  for (const b of comCnpj ?? []) {
    const cnpj = (b.cnpj ?? "").replace(/\D/g, "");
    if (cnpj.length === 14) porCnpj.set(cnpj, unidadeDestino(b.codigo, b.id, idTerc));
  }
  const rotulo = new Map(unidades.map((u) => [u.id, `${u.codigo} ${u.nome}`]));
  const resolver: ResolverUnidade = (textoFilial) => {
    const t = textoFilial.replace(/\s+/g, " ").trim();
    const cnpj = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/.exec(t)?.[0] ?? (/^\d{14}$/.test(t.replace(/\D/g, "")) ? t.replace(/\D/g, "") : null);
    if (cnpj) {
      const id = porCnpj.get(cnpj.replace(/\D/g, ""));
      if (id) return id;
    }
    const esp = ESPECIAIS[t.toUpperCase()];
    if (esp) return idDoCodigo(esp);
    const cod = /\bF\d{3}\b/i.exec(t)?.[0]?.toUpperCase();
    if (cod) return idDoCodigo(cod);
    return idDoCodigo(t.toUpperCase());
  };
  return { resolver, rotulo };
}

async function lerArquivos(fd: FormData) {
  const { arquivos, erro, descartar } = await receberArquivos(fd, "arquivos");
  if (erro) throw new Recado(erro);
  if (!arquivos.length) throw new Recado("Escolha pelo menos um arquivo .xlsx do Omie.");
  if (arquivos.length > MAX_PLANILHAS_OMIE) throw new Recado(`Envie até ${MAX_PLANILHAS_OMIE} arquivos por vez.`);
  const anoTxt = texto(fd, "ano");
  const ano = anoTxt && /^\d{4}$/.test(anoTxt) ? Number(anoTxt) : Number(hojeBrasil().slice(0, 4));
  const ref = texto(fd, "referencia");
  const dataReferencia = ref && ehData(ref) ? ref : hojeBrasil();
  const mesTxt = texto(fd, "mes");
  const mes = mesTxt && ehMes(mesTxt) ? mesTxt : null; // relatório em tabela (sem data) entra neste mês
  const { resolver, rotulo } = await montarResolvedor();
  const leituras: LeituraArquivo[] = [];
  const itens = [];
  for (const f of arquivos) {
    const problema = erroDoArquivo(f, PLANILHA_OMIE);
    if (problema) {
      leituras.push({ nome: f.name, formato: "desconhecido", lidos: 0, avisos: [problema], semUnidade: [], usaramReferencia: 0 });
      continue;
    }
    try {
      const r = lerPlanilhaOmie(f.name, Buffer.from(await f.arrayBuffer()), { ano, dataReferencia, resolverUnidade: resolver, mes });
      leituras.push(r.leitura);
      itens.push(...r.itens);
    } catch (e) {
      const aviso = recadoDe(e, "abrir planilha do Omie", "Não consegui abrir este arquivo. Exporte de novo do Omie em Excel (.xlsx).");
      leituras.push({ nome: f.name, formato: "desconhecido", lidos: 0, avisos: [aviso], semUnidade: [], usaramReferencia: 0 });
    }
  }
  return { leituras, itens, rotulo, nomes: arquivos.map((a) => a.name), descartar };
}

/** Uma ação para as duas etapas: "analisar" mostra a prévia; "importar" grava (os mesmos arquivos vêm de novo). */
export async function importarOmie(_prev: EstadoImportacao, fd: FormData): Promise<EstadoImportacao> {
  const sessao = await sessaoPara(ROTA, PAPEIS_LANCAR);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const etapa = texto(fd, "etapa") === "importar" ? "importar" : "analisar";
  let lidos: Awaited<ReturnType<typeof lerArquivos>>;
  try {
    lidos = await lerArquivos(fd);
  } catch (e) {
    return { erro: recadoDe(e, "ler as planilhas do Omie", "Não foi possível ler os arquivos. Tente de novo.") };
  }
  // "importar novo mês" (aba do Caixa contábil): só as linhas do mês escolhido entram; as dos outros meses ficam de fora
  const mesTxt = texto(fd, "mes");
  const mes = mesTxt && ehMes(mesTxt) ? mesTxt : null;
  const porMes = new Map<string, number>();
  for (const i of lidos.itens) porMes.set(i.data.slice(0, 7), (porMes.get(i.data.slice(0, 7)) ?? 0) + 1);
  const meses = [...porMes].map(([m, qtd]) => ({ mes: m, qtd })).sort((a, b) => a.mes.localeCompare(b.mes));
  const itensDoMes = mes ? lidos.itens.filter((i) => i.data.startsWith(mes)) : lidos.itens;
  const foraDoMes = lidos.itens.length - itensDoMes.length;
  if (mes && lidos.itens.length && !itensDoMes.length) {
    const tem = meses.map((m) => `${m.mes.slice(5)}/${m.mes.slice(0, 4)} (${m.qtd})`).join(", ");
    return { erro: `O arquivo não tem lançamentos de ${mes.slice(5)}/${mes.slice(0, 4)}. Meses no arquivo: ${tem}.`, leituras: lidos.leituras, meses, foraDoMes };
  }

  const supabase = await createClient();
  const admin = sessao.papel === "admin";
  let analise: Analise;
  try {
    analise = await analisarImportacao(supabase, itensDoMes, admin);
  } catch (e) {
    return { erro: recadoDe(e, "analisar a importação do Omie", "Não foi possível comparar os arquivos com o que já está no sistema. Tente de novo."), leituras: lidos.leituras };
  }

  if (etapa === "importar") {
    const incluirDuplicados = fd.get("incluir_duplicados") === "on";
    let r: Awaited<ReturnType<typeof executarImportacao>>;
    try {
      r = await executarImportacao(supabase, sessao.id, analise, incluirDuplicados, lidos.nomes);
    } catch (e) {
      return { erro: recadoDe(e, "importar do Omie", "Não foi possível importar. Veja em Importações recentes se algum lote entrou antes de tentar de novo."), leituras: lidos.leituras };
    }
    await lidos.descartar();
    revalidatePath("/financeiro");
    revalidatePath("/financeiro/lancamentos");
    revalidatePath("/financeiro/importar");
    revalidatePath("/financeiro/caixa-contabil");
    const voltar = texto(fd, "voltar");
    const destino = voltar && VOLTAS.has(voltar) ? voltar : ROTA;
    redirect(`${destino}?lote=${r.loteId}&inseridos=${r.inseridos}&pulados=${r.pulados}${mes ? `&mes=${mes}` : ""}`);
  }

  const porSituacao: Record<string, number> = {};
  for (const i of analise.itens) porSituacao[i.situacao] = (porSituacao[i.situacao] ?? 0) + 1;
  const { itens, ...resto } = analise;
  return {
    leituras: lidos.leituras,
    meses,
    foraDoMes,
    analise: {
      ...resto,
      porSituacao,
      amostra: itens.slice(0, 150).map((i) => ({ unidade: lidos.rotulo.get(i.branchId ?? "") ?? i.filialTexto, tipo: i.tipo, grupo: i.grupoFinal, categoria: i.categoria, valor: i.valor, data: i.data, situacao: i.situacao })),
    },
  };
}

export async function desfazerLoteImportacao(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoPara(ROTA, PAPEIS_FINANCEIRO);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const lote = texto(fd, "lote");
  if (!lote || !ehUuid(lote)) return { erro: "Importação não encontrada." };
  const voltar = texto(fd, "voltar");
  const tela = voltar && VOLTAS.has(voltar) ? voltar : ROTA;
  const supabase = await createClient();
  let removidos = 0;
  try {
    removidos = await desfazerLote(supabase, sessao.id, lote);
  } catch (e) {
    return { erro: recadoDe(e, "desfazer importação", "Não foi possível desfazer a importação. Atualize a página e confira o lote antes de tentar de novo.") };
  }
  revalidatePath("/financeiro");
  revalidatePath("/financeiro/lancamentos");
  revalidatePath("/financeiro/importar");
  revalidatePath("/financeiro/caixa-contabil");
  redirect(`${tela}?desfeito=${removidos}`);
}
