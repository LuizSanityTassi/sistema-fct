"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { diferencas, registrarAuditoria } from "@/lib/auditoria";
import type { ResultadoAcao } from "@/components/form/usar-acao";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { ehUuid } from "@/lib/data/filiais";
import { mesFechado } from "@/lib/data/financeiro";
import { recadoDe } from "@/lib/financeiro/erros";
import { PAPEIS_FINANCEIRO, PAPEIS_LANCAR, SO_ADMIN } from "@/lib/financeiro/permissoes";
import { TIPO_FIN_LABEL } from "@/lib/financeiro/rotulos";
import { lerNumero } from "@/lib/validacao/numeros";
import { competenciaValida } from "@/lib/rh/competencia";
import { createClient } from "@/lib/supabase/server";
import { Constants } from "@/lib/supabase/types";

export type EstadoLancamento = { erro?: string; erros?: Record<string, string> };

function texto(fd: FormData, nome: string) {
  const v = fd.get(nome);
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

function errosDoZod(e: z.ZodError) {
  const { fieldErrors } = z.flattenError(e);
  const erros: Record<string, string> = {};
  for (const [campo, mensagens] of Object.entries(fieldErrors)) {
    const primeira = (mensagens as string[] | undefined)?.[0];
    if (primeira) erros[campo] = primeira;
  }
  return erros;
}

const esquema = z.object({
  branch_id: z.uuid({ error: "Selecione a unidade." }),
  tipo: z.enum(Constants.public.Enums.fin_tipo, { error: "Escolha entre receber e pagar." }),
  categoria_id: z.uuid({ error: "Selecione a categoria." }),
  valor: z.preprocess(
    (v) => (typeof v === "string" ? (lerNumero(v) ?? Number.NaN) : v),
    z.number({ error: "Informe o valor." }).gt(0, "O valor precisa ser maior que zero.").max(100_000_000, "Valor muito alto."),
  ),
  data: z.iso.date({ error: "Informe uma data válida." }),
  descricao: z.string().trim().max(300, "Máximo de 300 caracteres.").optional(),
});

const CAMPOS = ["branch_id", "tipo", "categoria_id", "valor", "data", "descricao"] as const;

const ROTA = "/financeiro/lancamentos";
const naoSalvou = (error: unknown) => ({ erro: recadoDe(error, "salvar lançamento", "Não foi possível salvar o lançamento. Tente de novo.") });

function revalidar() {
  revalidatePath("/financeiro");
  revalidatePath(ROTA);
}

/** Por que esta pessoa não pode mexer no mês; null quando pode. Sem resposta do banco, também não deixa. */
async function impedimento(competencia: string, admin: boolean): Promise<string | null> {
  if (admin) return null;
  try {
    return (await mesFechado(competencia))
      ? `A competência ${competencia} está fechada pelo financeiro ou travada pelo contador. Peça para reabrir (administrador) ou liberar a trava (contador).`
      : null;
  } catch (e) {
    return recadoDe(e, "mês fechado", `Não foi possível conferir se ${competencia.slice(5)}/${competencia.slice(0, 4)} está fechado. Nada foi gravado; tente de novo.`);
  }
}

export async function salvarLancamento(id: string | null, _prev: EstadoLancamento, fd: FormData): Promise<EstadoLancamento> {
  const sessao = await sessaoPara(ROTA, PAPEIS_LANCAR);
  if (!sessao) return { erro: SEM_PERMISSAO };

  const r = esquema.safeParse(Object.fromEntries(CAMPOS.map((c) => [c, texto(fd, c)])));
  if (!r.success) return { erro: "Confira os campos destacados.", erros: errosDoZod(r.error) };
  const d = r.data;
  const competencia = d.data.slice(0, 7);
  const admin = sessao.papel === "admin";
  const noMes = await impedimento(competencia, admin);
  if (noMes) return { erro: noMes, erros: { data: "Este mês não aceita lançamento agora." } };

  const supabase = await createClient();
  const { data: categoria, error: erroNaCategoria } = await supabase.from("fin_categorias").select("id, tipo, ativo").eq("id", d.categoria_id).maybeSingle();
  if (erroNaCategoria) return naoSalvou(erroNaCategoria);
  if (!categoria) return { erro: "Categoria não encontrada.", erros: { categoria_id: "Selecione uma categoria válida." } };
  if (categoria.tipo !== d.tipo) {
    return { erro: "A categoria não é do mesmo tipo do lançamento.", erros: { categoria_id: `Escolha uma categoria de "${TIPO_FIN_LABEL[d.tipo]}".` } };
  }

  const registro = {
    branch_id: d.branch_id,
    tipo: d.tipo,
    categoria_id: d.categoria_id,
    valor: Math.round(d.valor * 100) / 100,
    data: d.data,
    competencia,
    descricao: d.descricao ?? null,
  };

  if (id) {
    const { data: atual, error: erroAoLer } = await supabase.from("fin_lancamentos").select("*").eq("id", id).maybeSingle();
    if (erroAoLer) return naoSalvou(erroAoLer);
    if (!atual) return { erro: "Lançamento não encontrado." };
    const noMesDeOrigem = await impedimento(atual.competencia.trim(), admin);
    if (noMesDeOrigem) return { erro: noMesDeOrigem };
    const { error } = await supabase.from("fin_lancamentos").update(registro).eq("id", id);
    if (error) return naoSalvou(error);
    const dif = diferencas(atual, registro);
    await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "fin_lancamentos", registroId: id, anterior: dif.anterior, novo: dif.novo });
  } else {
    if (!categoria.ativo) return { erro: "Essa categoria está inativa.", erros: { categoria_id: "Escolha uma categoria ativa." } };
    const { data: criado, error } = await supabase
      .from("fin_lancamentos")
      .insert({ ...registro, origem: "manual", created_by: sessao.id })
      .select("id")
      .single();
    if (error) return naoSalvou(error);
    await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "fin_lancamentos", registroId: criado.id, novo: registro });
  }

  revalidar();
  redirect(`${ROTA}?competencia=${competencia}&salvo=1`);
}

/** Exclusão definitiva (há auditoria com o registro anterior). Só Administrador e Financeiro. */
export async function excluirLancamento(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoPara(ROTA, PAPEIS_FINANCEIRO);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const id = texto(fd, "id");
  if (!id || !ehUuid(id)) return { erro: "Lançamento não encontrado." };

  const naoExcluiu = (error: unknown) => ({ erro: recadoDe(error, "excluir lançamento", "Não foi possível excluir o lançamento. Tente de novo.") });
  const supabase = await createClient();
  const { data: atual, error: erroAoLer } = await supabase.from("fin_lancamentos").select("*").eq("id", id).maybeSingle();
  if (erroAoLer) return naoExcluiu(erroAoLer);
  if (!atual) return { erro: "Este lançamento já não existe: outra pessoa pode ter excluído. Atualize a página." };
  const competencia = atual.competencia.trim();
  const noMes = await impedimento(competencia, sessao.papel === "admin");
  if (noMes) return { erro: noMes };
  const { data: excluidos, error } = await supabase.from("fin_lancamentos").delete().eq("id", id).select("id");
  if (error) return naoExcluiu(error);
  if (!excluidos.length) return { erro: "O lançamento não foi excluído. Atualize a página e tente de novo." };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "excluir", entidade: "fin_lancamentos", registroId: id, anterior: atual });
  revalidar();
  redirect(`${ROTA}?competencia=${competencia}&excluido=1`);
}

/** Fecha (admin/financeiro) ou reabre (admin) uma competência. Mês fechado bloqueia inclusão, edição e exclusão. */
export async function alterarFechamentoMes(fd: FormData): Promise<ResultadoAcao> {
  const acao = texto(fd, "acao");
  const sessao = await sessaoPara(ROTA, acao === "fechar" ? PAPEIS_FINANCEIRO : SO_ADMIN);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const competencia = texto(fd, "competencia");
  if (!competenciaValida(competencia) || (acao !== "fechar" && acao !== "reabrir")) return { erro: "Escolha o mês que quer fechar ou reabrir." };

  const supabase = await createClient();
  const { error } =
    acao === "fechar"
      ? await supabase
          .from("fin_meses_fechados")
          .upsert({ competencia, fechado_por: sessao.id, fechado_em: new Date().toISOString() }, { onConflict: "competencia" })
      : await supabase.from("fin_meses_fechados").delete().eq("competencia", competencia);
  if (error) return { erro: recadoDe(error, `${acao} o mês`, `Não foi possível ${acao} o mês. Tente de novo.`) };

  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "editar",
    entidade: "fin_meses_fechados",
    anterior: { competencia, fechado: acao === "reabrir" },
    novo: { competencia, fechado: acao === "fechar" },
  });
  revalidar();
  redirect(`${ROTA}?competencia=${competencia}&fechamento=${acao === "fechar" ? "fechado" : "reaberto"}`);
}
