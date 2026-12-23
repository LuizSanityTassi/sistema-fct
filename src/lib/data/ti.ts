import { dados, emLotes, FUNCAO_NAO_EXISTE, lerTudo } from "@/lib/data/consulta";
import { ehUuid } from "@/lib/data/filiais";
import { filaSetor, resumoFilaSetor } from "@/lib/data/fila-setor";
import { createClient } from "@/lib/supabase/server";
import { garantiaDoAtivo, limiteGarantiaVencendo, STATUS_ATIVO_LABEL, tipoAtivoValido, type StatusAtivo } from "@/lib/ti/rotulos";
import { hojeBrasil } from "@/lib/validacao/datas";
import { ehChaveDe, lerPagina, termoDeBusca, textoDe, type Parametros } from "@/lib/validacao/parametros";

export const TAMANHO_PAGINA = 25;

// ---------- fila de TI (chamados da categoria "ti") ----------

export const resumoFilaTi = () => resumoFilaSetor("ti");
export const filaTi = (limite = 10) => filaSetor("ti", limite);

// ---------- ativos ----------

export type FiltrosAtivos = { q?: string; filial?: string; tipo?: string; status: StatusAtivo | "ativos" | "todos"; garantia?: "vencendo"; pagina: number };

export function lerFiltrosAtivos(sp: Parametros): FiltrosAtivos {
  const [status, tipo, filial] = [textoDe(sp, "status"), textoDe(sp, "tipo"), textoDe(sp, "filial")];
  return {
    q: textoDe(sp, "q") || undefined,
    filial: ehUuid(filial) ? filial : undefined,
    tipo: tipoAtivoValido(tipo) ? tipo : undefined,
    status: status === "todos" || ehChaveDe(STATUS_ATIVO_LABEL, status) ? status : "ativos",
    garantia: textoDe(sp, "garantia") === "vencendo" ? "vencendo" : undefined,
    pagina: lerPagina(sp.pagina),
  };
}

export async function listarAtivos(f: FiltrosAtivos) {
  const supabase = await createClient();
  const de = (f.pagina - 1) * TAMANHO_PAGINA;
  let consulta = supabase
    .from("it_assets")
    .select(
      "id, tipo, descricao, patrimonio, numero_serie, status, valor, data_aquisicao, garantia_ate, branch_id, responsavel_employee_id, unidade:branches(id, codigo, nome), responsavel:employees!it_assets_responsavel_employee_id_fkey(id, nome)",
      { count: "exact" },
    )
    .eq("ativo", true);
  if (f.status === "ativos") consulta = consulta.neq("status", "baixado");
  else if (f.status !== "todos") consulta = consulta.eq("status", f.status);
  if (f.filial) consulta = consulta.eq("branch_id", f.filial);
  if (f.tipo) consulta = consulta.eq("tipo", f.tipo);
  const termo = termoDeBusca(f.q);
  if (termo) {
    const like = `%${termo}%`;
    consulta = consulta.or(`descricao.ilike.${like},patrimonio.ilike.${like},numero_serie.ilike.${like}`);
  }
  if (f.garantia) {
    const hoje = hojeBrasil();
    consulta = consulta.gte("garantia_ate", hoje).lte("garantia_ate", limiteGarantiaVencendo(hoje)).order("garantia_ate");
  }
  const { data, error, count } = await consulta
    .order("branch_id")
    .order("tipo")
    .order("descricao")
    .order("id") // equipamentos iguais: sem o desempate, um pode repetir numa página e faltar na outra
    .range(de, de + TAMANHO_PAGINA - 1);
  if (error) throw error;
  const total = count ?? 0;
  return { itens: data, total, pagina: f.pagina, paginas: Math.max(1, Math.ceil(total / TAMANHO_PAGINA)) };
}

export async function resumoAtivos() {
  const supabase = await createClient();
  const data = await lerTudo((de, ate) => supabase.from("it_assets").select("tipo, status, valor, branch_id, garantia_ate").eq("ativo", true).order("id").range(de, ate));
  const hoje = hojeBrasil();
  const porStatus: Record<StatusAtivo, number> = { em_uso: 0, estoque: 0, manutencao: 0, baixado: 0 };
  const porTipo = new Map<string, number>();
  const unidades = new Set<string>();
  let valorTotal = 0;
  let garantiaVencendo = 0;
  for (const a of data) {
    porStatus[a.status] += 1;
    if (a.status !== "baixado") {
      if (garantiaDoAtivo(a.garantia_ate, hoje)?.situacao === "vencendo") garantiaVencendo += 1;
      porTipo.set(a.tipo, (porTipo.get(a.tipo) ?? 0) + 1);
      valorTotal += Number(a.valor ?? 0);
      unidades.add(a.branch_id);
    }
  }
  return {
    total: data.length,
    porStatus,
    porTipo: [...porTipo.entries()].sort((a, b) => b[1] - a[1]),
    valorTotal,
    /** Fora os baixados, garantia acabando no prazo de `DIAS_GARANTIA_VENCENDO`: é a lista /ti/ativos?garantia=vencendo. */
    garantiaVencendo,
    unidadesComAtivos: unidades.size,
  };
}

export async function obterAtivo(id: string) {
  if (!ehUuid(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("it_assets")
    .select("*, unidade:branches(id, codigo, nome), responsavel:employees!it_assets_responsavel_employee_id_fkey(id, nome, cargo, status)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Histórico do equipamento (eventos automáticos e registros da TI), do mais novo para o mais antigo. */
export async function listarEventosDoAtivo(assetId: string) {
  if (!ehUuid(assetId)) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.from("it_asset_eventos").select("id, data, tipo, descricao, autor_nome, created_at").eq("asset_id", assetId).order("data", { ascending: false }).order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

// ---------- equipamento fora da TI: abertura de chamado, fichas da filial e do funcionário ----------

const COLUNA_NAO_EXISTE = "42703";
const codigoDoErro = (e: unknown) => (e instanceof Error ? (e.cause as { code?: string } | undefined)?.code : undefined);

/**
 * O que quem não é da TI vê de um equipamento: sem IP, nome na rede, AnyDesk, valor nem observações, e só das lojas da pessoa.
 * `vinculo`: o banco já liga chamado e equipamento (migração 0290). Antes dela, a leitura é na tabela, como sempre foi.
 */
async function resumoDosEquipamentos(filtro: { p_filial?: string; p_funcionario?: string; p_id?: string }) {
  const supabase = await createClient();
  try {
    return { vinculo: true, itens: await lerTudo((de, ate) => supabase.rpc("equipamentos_resumo", filtro).order("tipo").order("id").range(de, ate)) };
  } catch (e) {
    if (codigoDoErro(e) !== FUNCAO_NAO_EXISTE) throw e;
  }
  const linhas = await lerTudo((de, ate) => {
    let q = supabase.from("it_assets").select("id, branch_id, tipo, descricao, patrimonio, numero_serie, status, garantia_ate, responsavel_employee_id, unidade:branches(codigo, nome)").eq("ativo", true);
    if (filtro.p_filial) q = q.eq("branch_id", filtro.p_filial);
    if (filtro.p_funcionario) q = q.eq("responsavel_employee_id", filtro.p_funcionario);
    if (filtro.p_id) q = q.eq("id", filtro.p_id);
    return q.order("tipo").order("id").range(de, ate);
  });
  return { vinculo: false, itens: linhas.map(({ unidade, ...a }) => ({ ...a, unidade_codigo: unidade?.codigo ?? "", unidade_nome: unidade?.nome ?? "" })) };
}

/** Equipamentos da loja (ficha da filial). O nome do responsável só vem para quem pode ver funcionários. */
export async function equipamentosDaFilial(branchId: string) {
  const { itens } = await resumoDosEquipamentos({ p_filial: branchId });
  const supabase = await createClient();
  const nomes = new Map<string, string>();
  for (const lote of emLotes([...new Set(itens.flatMap((a) => a.responsavel_employee_id ?? []))]))
    for (const f of await dados(supabase.from("employees").select("id, nome").in("id", lote))) nomes.set(f.id, f.nome);
  return itens.map((a) => {
    const nome = nomes.get(a.responsavel_employee_id ?? "");
    return { ...a, responsavel: nome ? { nome } : null };
  });
}

/** Equipamentos no nome da pessoa (ficha do funcionário). */
export const equipamentosDoFuncionario = async (employeeId: string) => (await resumoDosEquipamentos({ p_funcionario: employeeId })).itens.map((a) => ({ ...a, filial: { codigo: a.unidade_codigo } }));

const paraChamado = ({ id, branch_id, tipo, descricao, patrimonio }: { id: string; branch_id: string; tipo: string; descricao: string; patrimonio: string | null }) => ({ id, branch_id, tipo, descricao, patrimonio });

/** Equipamentos da unidade para escolher na abertura do chamado (vazio enquanto o banco não liga um ao outro). */
export async function equipamentosParaChamado(unidade: string) {
  const { vinculo, itens } = await resumoDosEquipamentos({ p_filial: unidade });
  return vinculo ? itens.filter((a) => a.status !== "baixado").map(paraChamado) : [];
}

/** Um equipamento que a pessoa pode ver, para ligar ao chamado. */
export async function equipamentoParaChamado(id: string) {
  const { vinculo, itens } = await resumoDosEquipamentos({ p_id: id });
  return vinculo && itens.length ? paraChamado(itens[0]) : null;
}

/** O equipamento do chamado, para quem vê o chamado. null = não foi escolhido nenhum. */
export async function equipamentoDoChamado(chamadoId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("chamado_equipamento", { p_chamado: chamadoId }).maybeSingle();
  if (error && error.code !== FUNCAO_NAO_EXISTE) throw new Error(error.message, { cause: error });
  return data;
}

/** Chamados abertos para o equipamento, do mais novo para o mais antigo. undefined = o banco ainda não liga um ao outro. */
export async function chamadosDoAtivo(ativoId: string) {
  const supabase = await createClient();
  try {
    return await lerTudo((de, ate) => supabase.from("tickets").select("id, numero, titulo, status, created_at, resolved_at").eq("asset_id", ativoId).order("created_at", { ascending: false }).order("id").range(de, ate));
  } catch (e) {
    if (codigoDoErro(e) === COLUNA_NAO_EXISTE) return undefined;
    throw e;
  }
}
