import { FUNCAO_NAO_EXISTE } from "@/lib/data/consulta";
import { ehUuid } from "@/lib/data/filiais";
import { CATEGORIA_DOC_LABEL, type CategoriaDocumento } from "@/lib/rh/rotulos";
import { createClient } from "@/lib/supabase/server";
import { ehChaveDe, lerPagina, termoDeBusca, textoDe, type Parametros } from "@/lib/validacao/parametros";

export const TAMANHO_PAGINA = 25;

// ---------- por funcionário ----------

export async function listarDocumentosDoFuncionario(employeeId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employee_documents")
    .select("id, categoria, nome, descricao, data_documento, storage_path, created_at, assinatura, assinado_path, enviado_por:profiles(nome)")
    .eq("employee_id", employeeId)
    .eq("ativo", true)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function listarAsoDoFuncionario(employeeId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employee_aso")
    .select("id, tipo, data_realizacao, data_validade, storage_path, observacoes, created_at")
    .eq("employee_id", employeeId)
    .eq("ativo", true)
    .order("data_realizacao", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return data;
}

export type TipoArquivo = "documento" | "aso" | "holerite" | "anexo" | "caixa" | "sangria" | "comprovante" | "justificativa" | "alvara";

/** Para download: devolve o caminho no Storage (o RLS decide se o usuário pode ver). */
export async function obterArquivo(tipo: TipoArquivo, id: string, opcoes: { original?: boolean } = {}) {
  if (!ehUuid(id)) return null;
  const supabase = await createClient();
  if (tipo === "documento") {
    const { data } = await supabase
      .from("employee_documents")
      .select("id, nome, storage_path, assinado_path")
      .eq("id", id)
      .maybeSingle();
    if (!data) return null;
    // documento já assinado: o que vale é o assinado; o original continua guardado
    return data.assinado_path && !opcoes.original ? { nome: `${data.nome} (assinado)`, storage_path: data.assinado_path } : { nome: data.nome, storage_path: data.storage_path };
  }
  if (tipo === "holerite") {
    const { data } = await supabase
      .from("payroll_records")
      .select("id, competencia, storage_path")
      .eq("id", id)
      .maybeSingle();
    return data?.storage_path ? { nome: `holerite-${data.competencia}`, storage_path: data.storage_path } : null;
  }
  if (tipo === "anexo") {
    const { data } = await supabase
      .from("ticket_attachments")
      .select("id, nome, storage_path")
      .eq("id", id)
      .maybeSingle();
    return data ? { nome: data.nome, storage_path: data.storage_path } : null;
  }
  if (tipo === "sangria") {
    const { data } = await supabase.from("sangria_anexos").select("id, nome, storage_path").eq("id", id).maybeSingle();
    return data ? { nome: data.nome, storage_path: data.storage_path } : null;
  }
  if (tipo === "comprovante") {
    const { data } = await supabase.from("venda_comprovante_anexos").select("id, nome, storage_path").eq("id", id).maybeSingle();
    return data ? { nome: data.nome, storage_path: data.storage_path } : null;
  }
  if (tipo === "alvara") {
    const { data } = await supabase.from("filial_documentos").select("id, anexo_path, anexo_nome").eq("id", id).maybeSingle();
    return data?.anexo_path ? { nome: data.anexo_nome ?? "documento", storage_path: data.anexo_path } : null;
  }
  if (tipo === "justificativa") {
    const { data } = await supabase.from("ponto_justificativas").select("id, anexo_path, anexo_nome").eq("id", id).maybeSingle();
    return data?.anexo_path ? { nome: data.anexo_nome ?? "comprovante", storage_path: data.anexo_path } : null;
  }
  if (tipo === "caixa") {
    const { data } = await supabase.from("caixa_anexos").select("id, nome, storage_path").eq("id", id).maybeSingle();
    return data ? { nome: data.nome, storage_path: data.storage_path } : null;
  }
  const { data } = await supabase.from("employee_aso").select("id, tipo, storage_path").eq("id", id).maybeSingle();
  return data?.storage_path ? { nome: `ASO ${data.tipo}`, storage_path: data.storage_path } : null;
}

// ---------- lista geral (menu Documentos) ----------

export type FiltrosDocumentos = {
  q?: string;
  filial?: string;
  categoria?: CategoriaDocumento;
  pagina: number;
};

export function lerFiltrosDocumentos(sp: Parametros): FiltrosDocumentos {
  const [filial, categoria] = [textoDe(sp, "filial"), textoDe(sp, "categoria")];
  return {
    q: textoDe(sp, "q") || undefined,
    filial: ehUuid(filial) ? filial : undefined,
    categoria: ehChaveDe(CATEGORIA_DOC_LABEL, categoria) ? categoria : undefined,
    pagina: lerPagina(sp.pagina),
  };
}

export async function listarDocumentos(f: FiltrosDocumentos) {
  const supabase = await createClient();
  const de = (f.pagina - 1) * TAMANHO_PAGINA;
  let consulta = supabase
    .from("employee_documents")
    .select(
      "id, categoria, nome, data_documento, created_at, assinatura, employees!inner(id, nome, branch_id, branches!employees_branch_id_fkey(id, codigo, nome))",
      { count: "exact" },
    )
    .eq("ativo", true);
  if (f.categoria) consulta = consulta.eq("categoria", f.categoria);
  if (f.filial) consulta = consulta.eq("employees.branch_id", f.filial);
  const termo = termoDeBusca(f.q);
  if (termo) consulta = consulta.ilike("employees.nome", `%${termo}%`);
  const { data, error, count } = await consulta
    .order("created_at", { ascending: false })
    .order("id")
    .range(de, de + TAMANHO_PAGINA - 1);
  if (error) throw error;
  const total = count ?? 0;
  return { itens: data, total, pagina: f.pagina, paginas: Math.max(1, Math.ceil(total / TAMANHO_PAGINA)) };
}

/** Documentos que passam pela assinatura do funcionário (o RLS mostra ao gerente só os da filial dele). */
export async function listarAssinaturas(situacao: "aguardando" | "assinado") {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employee_documents")
    .select("id, categoria, nome, descricao, created_at, assinado_em, enviado_por:profiles(nome), employees!inner(id, nome, status, branches!employees_branch_id_fkey(codigo, nome))")
    .eq("ativo", true)
    .eq("assinatura", situacao)
    .order(situacao === "aguardando" ? "created_at" : "assinado_em", { ascending: situacao === "aguardando" })
    .limit(200);
  if (error) throw error;
  return data;
}

/** Empresa do funcionário para a ficha de registro (a filial) e a declaração do banco (a empresa do grupo). */
export async function carregarEmpresaDaFilial(branchId: string | null) {
  if (!branchId) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("branches")
    .select("razao_social, cnpj, organizations(id, razao_social, cnpj, razao_declaracao, endereco_declaracao)")
    .eq("id", branchId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Nome e CPF do sócio para a declaração do banco: a função do banco só responde para Administrador e RH (migração 0235). */
export async function carregarSocioDaEmpresa(organizationId: string): Promise<{ nome: string | null; cpf: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("rh_socio_da_empresa", { p_empresa: organizationId });
  if (!error) return data?.[0] ?? { nome: null, cpf: null };
  if (error.code !== FUNCAO_NAO_EXISTE) throw error;
  // enquanto a migração 0235 não é aplicada, as colunas ainda abrem direto na tabela
  const antes = await supabase.from("organizations").select("socio_nome, socio_cpf").eq("id", organizationId).maybeSingle();
  if (antes.error) throw antes.error;
  return { nome: antes.data?.socio_nome ?? null, cpf: antes.data?.socio_cpf ?? null };
}

/** Assinatura do sócio para a declaração do banco (o RLS só libera para Admin e RH). */
export async function carregarAssinaturaDoSocio(organizationId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("rh_assinatura_socio").select("imagem").eq("organization_id", organizationId).maybeSingle();
  return data?.imagem ?? null;
}
