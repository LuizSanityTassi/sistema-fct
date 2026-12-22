import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Sessao } from "@/lib/auth/session";
import { lerLista } from "@/lib/data/consulta";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/types";
import { lerPagina, termoDeBusca } from "@/lib/validacao/parametros";

/** Empresa do cadastro (VARELA, NAZÁRIO…) de cada filial, para regras por empresa (ex.: quebra do farmacêutico). */
export async function empresaDasFiliais(supabase: SupabaseClient<Database>) {
  const { data, error } = await supabase.from("branches").select("id, organizacao:organizations(nome_fantasia)");
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((b) => [b.id, (b.organizacao as { nome_fantasia: string | null } | null)?.nome_fantasia ?? null]));
}

export const TAMANHO_PAGINA = 25;

// Regionais conhecidas; outras cadastradas aparecem junto (ver listarRegionais).
export const REGIONAIS_PADRAO = [
  "Sul",
  "Serra",
  "Vale do Itajaí",
  "Oeste",
  "Blumenau",
  "Administrativo",
  "Terceirizadas",
];

export type StatusFiltro = "ativas" | "inativas" | "todas";
export type FiltrosFiliais = {
  q?: string;
  grupo?: string;
  regional?: string;
  status: StatusFiltro;
  pagina: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ehUuid = (v: string) => UUID.test(v);

/** Converte os searchParams da URL em filtros válidos (valores inválidos caem no padrão). */
export function lerFiltros(sp: Record<string, string | string[] | undefined>): FiltrosFiliais {
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k].trim() : "");
  const status = s("status");
  return {
    q: s("q") || undefined,
    grupo: ehUuid(s("grupo")) ? s("grupo") : undefined,
    regional: s("regional") || undefined,
    status: status === "inativas" || status === "todas" ? status : "ativas",
    pagina: lerPagina(s("pagina")),
  };
}

/** Todas as colunas da empresa, menos as do sócio: essas só abrem para Administrador e RH (carregarSocioDaEmpresa). */
export const COLUNAS_EMPRESA = "id, razao_social, nome_fantasia, cnpj, ativo, created_at, updated_at, razao_declaracao, endereco_declaracao";

export const listarOrganizacoes = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("organizations").select(COLUNAS_EMPRESA).order("nome_fantasia");
  if (error) throw error;
  return data;
});

export async function contarUnidadesPorOrganizacao() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("branches").select("organization_id, ativo");
  if (error) throw error;
  const mapa = new Map<string, { total: number; ativas: number }>();
  for (const b of data) {
    const m = mapa.get(b.organization_id) ?? { total: 0, ativas: 0 };
    m.total += 1;
    if (b.ativo) m.ativas += 1;
    mapa.set(b.organization_id, m);
  }
  return mapa;
}

export async function listarRegionais() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("branches").select("regional");
  if (error) throw error;
  const conjunto = new Set<string>(REGIONAIS_PADRAO);
  for (const b of data) if (b.regional) conjunto.add(b.regional);
  return [...conjunto];
}

/** Funcionários (não desligados) por unidade. Só conta os que a pessoa vê: unidade sem linha não quer dizer "nenhum". */
export async function contagemFuncionarios() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("branch_employee_counts").select("branch_id, total");
  if (error) throw error;
  return new Map(data.map((c) => [c.branch_id ?? "", c.total ?? 0]));
}

/** Filtro da busca por código, nome, razão social ou CNPJ (com ou sem a pontuação). */
function filtroDeBusca(q: string | undefined) {
  const termo = termoDeBusca(q);
  if (!termo) return null;
  const like = `%${termo.replace(/ /g, "%")}%`;
  const filtros = ["codigo", "nome", "razao_social", "cnpj"].map((coluna) => `${coluna}.ilike.${like}`);
  // o CNPJ é guardado como 12.345.678/0001-90: quem digita só os números (a raiz ou ele todo) também acha ("_" = a pontuação)
  const partes = /^(\d{2})(\d{3})(\d{3})(\d{0,4})(\d{0,2})$/.exec(termo);
  if (partes) filtros.push(`cnpj.ilike.${partes.slice(1).filter(Boolean).join("_")}%`);
  return filtros.join(",");
}

type Quem = Pick<Sessao, "papel" | "branchId" | "regional">;
/** A pessoa vê os funcionários desta unidade? (A regra é a de `employees` no banco; TI e Financeiro não veem os de nenhuma.) */
export const veFuncionarios = (quem: Quem, filial: { id: string; regional: string | null }) =>
  quem.papel === "admin" ||
  quem.papel === "rh" ||
  quem.papel === "diretor_compras" ||
  (quem.papel === "gerente" && filial.id === quem.branchId) ||
  (quem.papel === "coordenador" && !!quem.regional && filial.regional === quem.regional);

export async function listarFiliais(f: FiltrosFiliais, quem: Quem) {
  const supabase = await createClient();
  const busca = filtroDeBusca(f.q);
  const [{ linhas, ...lista }, funcionarios] = await Promise.all([
    lerLista(
      (de, ate) => {
        let consulta = supabase
          .from("branches")
          .select(
            "id, codigo, nome, razao_social, cnpj, regional, cidade, estado, ativo, responsavel_nome, organization_id, organizations(id, nome_fantasia), responsavel:employees!branches_responsavel_employee_id_fkey(id, nome)",
            { count: "exact" },
          );
        if (f.status !== "todas") consulta = consulta.eq("ativo", f.status === "ativas");
        if (f.grupo) consulta = consulta.eq("organization_id", f.grupo);
        if (f.regional) consulta = consulta.eq("regional", f.regional);
        if (busca) consulta = consulta.or(busca);
        return consulta.order("codigo").order("id").range(de, ate);
      },
      f.pagina,
      TAMANHO_PAGINA,
    ),
    contagemFuncionarios(),
  ]);
  return {
    ...lista,
    // null: a pessoa não vê os funcionários dali, e zero seria mentira
    itens: linhas.map((b) => ({ ...b, funcionarios: funcionarios.get(b.id) ?? (veFuncionarios(quem, b) ? 0 : null) })),
  };
}

export type FilialLista = Awaited<ReturnType<typeof listarFiliais>>["itens"][number];

export const obterFilial = cache(async (id: string) => {
  if (!ehUuid(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("branches")
    .select(
      "*, organizations(id, nome_fantasia, razao_social), responsavel:employees!branches_responsavel_employee_id_fkey(id, nome, cargo)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
});

export type FilialDetalhe = NonNullable<Awaited<ReturnType<typeof obterFilial>>>;

export async function listarFuncionariosDaFilial(branchId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employees")
    .select("id, matricula, nome, cargo, data_admissao, status")
    .eq("branch_id", branchId)
    .order("nome");
  if (error) throw error;
  return data;
}

/** Funcionários ativos para escolher como responsável (com o código da unidade onde trabalham). */
export async function listarFuncionariosParaSelecao() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employees")
    .select("id, nome, cargo, unidade:branches!employees_branch_id_fkey(codigo)")
    .eq("status", "ativo")
    .order("nome");
  if (error) throw error;
  return data.map((f) => ({
    id: f.id,
    nome: f.nome,
    cargo: f.cargo,
    unidade: codigoUnidade(f.unidade),
  }));
}

function codigoUnidade(u: unknown): string | null {
  if (Array.isArray(u)) return (u[0] as { codigo?: string } | undefined)?.codigo ?? null;
  return (u as { codigo?: string } | null)?.codigo ?? null;
}

export const obterOrganizacao = cache(async (id: string) => {
  if (!ehUuid(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("organizations").select(COLUNAS_EMPRESA).eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
});
