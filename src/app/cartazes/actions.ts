"use server";

import { receberArquivo } from "@/lib/arquivos/receber";
import { erroDoArquivo } from "@/lib/arquivos/regras";
import { lerPlanilhaPrecos } from "@/lib/auditoria/precos-planilha";
import { sessaoPara } from "@/lib/auth/session";
import { PLANILHA_CARTAZES } from "@/lib/cartazes/regras";
import { buscarProdutoTrier } from "@/lib/conciliacao/trier-robo";
import { credenciaisTrierServico, motivoSemTrier } from "@/lib/integracoes/segredos";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/types";

export type ProdutoAchado = {
  codigo: string;
  descricao: string;
  preco: number;
  ean: string | null;
  linha: string | null;
  fabricante: string | null;
  origem: "base" | "trier" | "planilha";
  precoLiquido?: number | null;
};
export type ResultadoBusca = { itens: ProdutoAchado[]; erro?: string; aviso?: string };

// o Trier ao vivo é consultado com o login do robô (Integrações): os mesmos papéis da auditoria de precificação
const PAPEIS_TRIER = new Set(["admin", "financeiro", "coordenador"]);

const sessaoComAcesso = () => sessaoPara("/cartazes");

/** Código: o preço vem do Trier (o atual). Sem Trier ou sem o código lá, cai na base de preços. Nome ou EAN: base de preços. */
export async function buscarProdutoCartaz(termo: string): Promise<ResultadoBusca> {
  const sessao = await sessaoComAcesso();
  if (!sessao) return { itens: [], erro: "Sem acesso ao criador de cartazes." };
  const t = String(termo ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (t.length < 2) return { itens: [], erro: "Digite pelo menos 2 letras ou o código." };
  const ehCodigo = /^\d{1,14}$/.test(t);
  const codigo = t.replace(/^0+(?=\d)/, "");

  // 1) código: Trier ao vivo primeiro (quem pode consultar o Trier)
  let avisoTrier = "";
  if (ehCodigo && PAPEIS_TRIER.has(sessao.papel)) {
    const admin = createAdminClient();
    const cred = admin ? await credenciaisTrierServico(admin) : null;
    if (admin && cred?.usuario && cred.senha) {
      const t0 = Date.now();
      const r = await buscarProdutoTrier(cred, codigo, 30_000);
      await admin.from("integracao_diagnosticos").insert({
        sistema: "trier",
        criado_por: sessao.id,
        resumo: { tema: "produto_trier", origem: "cartazes", codigo, ok: !!r.produto, motivo: r.motivo ?? null, preco: r.produto?.preco ?? null, ms: Date.now() - t0 },
        dados: r.diag as unknown as Json,
      });
      if (r.produto) {
        return { itens: [{ codigo, descricao: r.produto.descricao, preco: r.produto.preco, ean: null, linha: null, fabricante: null, origem: "trier", precoLiquido: r.produto.precoLiquido }] };
      }
      avisoTrier = `Não achei o código ${codigo} no Trier${r.motivo ? ` (${r.motivo})` : ""}.`;
    } else {
      avisoTrier = `${motivoSemTrier(cred ?? {})} O preço veio da base de preços.`;
    }
  }

  // 2) base de preços (nome, EAN ou código que o Trier não achou)
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cartaz_buscar_precos", { p_termo: t });
  if (error) return { itens: [], erro: `Não consegui buscar na base de preços: ${error.message}` };
  const itens: ProdutoAchado[] = (data ?? []).map((p) => ({ codigo: p.codigo, descricao: p.descricao, preco: Number(p.preco), ean: p.ean, linha: p.linha, fabricante: p.fabricante, origem: "base" }));
  if (itens.length) return { itens, aviso: avisoTrier || undefined };
  if (!ehCodigo) return { itens, aviso: "Não está na base de preços. Digite o nome e o preço à mão." };
  return { itens, aviso: avisoTrier || "Não achei o código na base de preços. Digite o nome e o preço à mão." };
}

/** Laboratórios que têm produtos na base de preços (fabricante do Click, casado pelo EAN), com quantos produtos cada um tem. */
export async function listarLaboratoriosCartaz(): Promise<{ laboratorios: { nome: string; produtos: number }[]; erro?: string }> {
  const sessao = await sessaoComAcesso();
  if (!sessao) return { laboratorios: [], erro: "Sem acesso ao criador de cartazes." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cartaz_laboratorios");
  if (error) return { laboratorios: [], erro: `Não consegui listar os laboratórios: ${error.message}` };
  return { laboratorios: (data ?? []).map((l) => ({ nome: l.laboratorio, produtos: Number(l.produtos) })) };
}

/** Produtos de um laboratório da base de preços (até 200), para entrar no cartaz de uma vez. */
export async function produtosDoLaboratorioCartaz(laboratorio: string): Promise<ResultadoBusca> {
  const sessao = await sessaoComAcesso();
  if (!sessao) return { itens: [], erro: "Sem acesso ao criador de cartazes." };
  const lab = String(laboratorio ?? "").trim().slice(0, 120);
  if (!lab) return { itens: [], erro: "Escolha um laboratório." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cartaz_produtos_do_laboratorio", { p_laboratorio: lab });
  if (error) return { itens: [], erro: `Não consegui buscar os produtos: ${error.message}` };
  const itens: ProdutoAchado[] = (data ?? []).map((p) => ({ codigo: p.codigo, descricao: p.descricao, preco: Number(p.preco), ean: p.ean, linha: p.linha, fabricante: p.fabricante, origem: "base" }));
  return { itens, aviso: itens.length === 200 ? "Mostrando os 200 primeiros do laboratório." : undefined };
}

/** Lista de produtos de uma planilha (exportada do Trier: código, descrição e preço) para fazer vários cartazes de uma vez. */
export async function lerPlanilhaCartazes(fd: FormData): Promise<ResultadoBusca> {
  const sessao = await sessaoComAcesso();
  if (!sessao) return { itens: [], erro: "Sem acesso ao criador de cartazes." };
  const { arquivo: arq, erro, descartar } = await receberArquivo(fd, "planilha");
  if (!arq) return { itens: [], erro: erro ?? "Escolha a planilha." };
  try {
    const motivo = erroDoArquivo(arq, PLANILHA_CARTAZES);
    if (motivo) return { itens: [], erro: motivo };
    const leitura = lerPlanilhaPrecos(Buffer.from(await arq.arrayBuffer()));
    const MAX = 300;
    return {
      itens: leitura.produtos.slice(0, MAX).map((p) => ({ codigo: p.codigo, descricao: p.descricao, preco: p.preco, ean: p.ean, linha: null, fabricante: null, origem: "planilha" })),
      aviso: leitura.produtos.length > MAX ? `A planilha tem ${leitura.produtos.length} produtos: vieram os ${MAX} primeiros.` : undefined,
    };
  } catch (e) {
    return { itens: [], erro: e instanceof Error ? e.message : "Não consegui ler a planilha." };
  } finally {
    await descartar(); // a tela não guarda a escolha: lida ou não, a planilha não serve mais
  }
}
