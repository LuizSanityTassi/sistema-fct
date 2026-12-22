import { cache } from "react";
import { lerLista, lerTudo } from "@/lib/data/consulta";
import { ehUuid } from "@/lib/data/filiais";
import { ehPapel, type AppRole } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { lerPagina, termoDeBusca, textoDe, type Parametros } from "@/lib/validacao/parametros";

export const TAMANHO_PAGINA = 25;

export type FiltrosUsuarios = { q?: string; papel?: AppRole; situacao: "ativos" | "inativos" | "todos"; pagina: number };

export function lerFiltrosUsuarios(sp: Parametros): FiltrosUsuarios {
  const situacao = textoDe(sp, "situacao");
  const papel = textoDe(sp, "papel");
  return {
    q: textoDe(sp, "q") || undefined,
    papel: ehPapel(papel) ? papel : undefined,
    situacao: situacao === "inativos" || situacao === "todos" ? situacao : "ativos",
    pagina: lerPagina(sp.pagina),
  };
}

export async function listarUsuarios(f: FiltrosUsuarios) {
  const supabase = await createClient();
  const termo = termoDeBusca(f.q);
  const { linhas, ...r } = await lerLista((de, ate) => {
    let consulta = supabase
      .from("profiles")
      .select("id, nome, email, papel, admin_sistema, equipe_manutencao, ativo, ultimo_acesso, created_at, branch_id, unidade:branches!profiles_branch_id_fkey(id, codigo, nome)", { count: "exact" });
    if (f.situacao !== "todos") consulta = consulta.eq("ativo", f.situacao === "ativos");
    if (f.papel) consulta = consulta.eq("papel", f.papel);
    if (termo) consulta = consulta.or(`nome.ilike.%${termo}%,email.ilike.%${termo}%`);
    return consulta.order("nome").order("id").range(de, ate);
  }, f.pagina, TAMANHO_PAGINA);
  return { itens: linhas, ...r };
}

export const obterUsuario = cache(async (id: string) => {
  if (!ehUuid(id)) return null;
  const supabase = await createClient();
  const [{ data, error }, { data: acessos }, { data: comite }, { data: telas }] = await Promise.all([
    supabase.from("profiles").select("*, unidade:branches!profiles_branch_id_fkey(id, codigo, nome)").eq("id", id).maybeSingle(),
    supabase.from("user_branch_access").select("branch_id").eq("user_id", id),
    supabase.from("denuncia_responsaveis").select("user_id").eq("user_id", id).maybeSingle(),
    supabase.from("acesso_telas").select("rota").eq("user_id", id),
  ]);
  if (error) throw error;
  if (!data) return null;
  return { ...data, filiaisAdicionais: (acessos ?? []).map((a) => a.branch_id), respondeDenuncias: !!comite, telas: (telas ?? []).map((t) => t.rota) };
});

export async function contarPorPapel() {
  const supabase = await createClient();
  const ativos = await lerTudo((de, ate) => supabase.from("profiles").select("papel").eq("ativo", true).order("id").range(de, ate));
  const r: Record<string, number> = {};
  for (const p of ativos) r[p.papel] = (r[p.papel] ?? 0) + 1;
  return r;
}

export type SituacaoAcesso = { confirmado: boolean; convidadoEm: string | null; ultimoLogin: string | null };

/** Por usuário: já criou a senha (confirmado), quando recebeu o convite e o último login. Só admin enxerga. */
export async function situacaoAcesso() {
  const supabase = await createClient();
  const linhas = await lerTudo((de, ate) => supabase.rpc("usuarios_acesso").order("id").range(de, ate));
  return new Map<string, SituacaoAcesso>(linhas.map((r) => [r.id, { confirmado: r.confirmado, convidadoEm: r.convidado_em, ultimoLogin: r.ultimo_login }]));
}

export type ConvitePendente = { id: string; nome: string; email: string; branchId: string | null; codigo: string | null; filial: string | null };

/** Logins ativos que ainda não receberam o convite (conta criada sem e-mail, sem senha). */
export async function convitesPendentes(): Promise<ConvitePendente[]> {
  const supabase = await createClient();
  const [acesso, ativos] = await Promise.all([
    situacaoAcesso(),
    lerTudo((de, ate) =>
      supabase.from("profiles").select("id, nome, email, ativo, branch_id, unidade:branches!profiles_branch_id_fkey(codigo, nome)").eq("ativo", true).not("email", "is", null).order("nome").order("id").range(de, ate),
    ),
  ]);
  return ativos.flatMap((p) => {
    const s = acesso.get(p.id);
    if (!p.email || !s || s.confirmado || s.convidadoEm) return [];
    return [{ id: p.id, nome: p.nome, email: p.email, branchId: p.branch_id, codigo: p.unidade?.codigo ?? null, filial: p.unidade?.nome ?? null }];
  });
}

/** Fichas do RH que já têm um login ligado. */
async function fichasComLogin(supabase: Awaited<ReturnType<typeof createClient>>) {
  const ligados = await lerTudo((de, ate) => supabase.from("profiles").select("employee_id").not("employee_id", "is", null).order("id").range(de, ate));
  return new Set(ligados.map((l) => l.employee_id));
}

export type FichaParaVinculo = { id: string; nome: string; matricula: string | null; cargo: string | null; filial: string | null };

/**
 * Fichas do RH que podem ser ligadas a um usuário novo no convite: não desligadas e ainda sem login ligado.
 * Só o necessário para a busca pelo nome (sem CPF, salário ou outro dado sensível).
 */
export async function listarFichasParaVinculo(): Promise<FichaParaVinculo[]> {
  const supabase = await createClient();
  const [fichas, comLogin] = await Promise.all([
    lerTudo((de, ate) => supabase.from("employees").select("id, nome, matricula, cargo, unidade:branches!employees_branch_id_fkey(codigo)").neq("status", "desligado").order("nome").order("id").range(de, ate)),
    fichasComLogin(supabase),
  ]);
  return fichas
    .filter((f) => !comLogin.has(f.id))
    .map((f) => ({ id: f.id, nome: f.nome, matricula: f.matricula, cargo: f.cargo, filial: f.unidade?.codigo ?? null }));
}

/** Funcionários ativos com e-mail na ficha e sem login ligado (ex.: e-mail digitado errado na planilha do RH). */
export async function funcionariosSemLogin() {
  const supabase = await createClient();
  const [fichas, comLogin] = await Promise.all([
    lerTudo((de, ate) => supabase.from("employees").select("id, nome, email").neq("status", "desligado").not("email", "is", null).order("nome").order("id").range(de, ate)),
    fichasComLogin(supabase),
  ]);
  return fichas.filter((f) => !comLogin.has(f.id));
}
