import { lerLista, lerTudo } from "@/lib/data/consulta";
import { ehUuid } from "@/lib/data/filiais";
import { createClient } from "@/lib/supabase/server";
import { ehData, limitesDoPeriodo } from "@/lib/validacao/datas";
import { ehChaveDe, lerPagina, textoDe, type Parametros } from "@/lib/validacao/parametros";

export const TAMANHO_PAGINA = 50;

export const ENTIDADES_AUDITADAS: Record<string, string> = {
  sistema_config: "Configurações do portal",
  organizations: "Grupos",
  branches: "Unidades",
  employees: "Funcionários",
  employee_salaries: "Salários",
  employee_documents: "Documentos",
  employee_aso: "ASO",
  payroll_records: "Folha",
  tickets: "Chamados",
  profiles: "Usuários",
  user_branch_access: "Acesso a unidades",
  acesso_telas: "Telas liberadas",
  folha_lancamentos: "Lançamentos da folha",
  folha_eventos: "Eventos da folha",
  folha_empresas_dominio: "Empresas na Domínio",
  denuncias: "Canal de denúncias",
  denuncia_responsaveis: "Acesso às denúncias",
  caixa_diferencas: "Diferença de caixa",
  caixa_operadores: "Operadores do caixa",
  caixa_gestores: "Gestores das quebras",
  fin_fluxo_notas: "Anotações do fluxo de caixa",
  vendas_vendedor_vinculo: "Acesso dos vendedores",
  ponto_marcacoes: "Ponto · marcações",
  ponto_ajustes: "Ponto · ajustes",
  ponto_justificativas: "Ponto · justificativas",
  ponto_fechamentos: "Ponto · fechamentos",
  ponto_banco_movimentos: "Ponto · banco de horas",
  ponto_vinculos: "Ponto · jornada do funcionário",
  ponto_programacao: "Ponto · escalas",
  ponto_ausencias: "Ponto · ausências",
  ponto_jornadas: "Ponto · modelos de jornada",
  ponto_config_filial: "Ponto · configuração da filial",
  ponto_feriados: "Ponto · feriados",
  ponto_pins: "Ponto · PIN",
  ponto_relatorios: "Ponto · exportações",
  ia_consulta: "Consultas do assistente",
};

export const ACOES_AUDITADAS: Record<string, string> = {
  criar: "Criou",
  editar: "Editou",
  inativar: "Inativou",
  reativar: "Reativou",
  importar: "Importou",
  excluir: "Excluiu",
  convidar: "Convidou",
  exportar: "Exportou",
  senha: "Senha e acesso",
};

export type FiltrosAuditoria = {
  usuario?: string;
  entidade?: string;
  acao?: string;
  de?: string;
  ate?: string;
  registro?: string;
  /** Vazio = o que as telas registram; "banco" = o registro automático do banco. */
  origem?: "banco";
  pagina: number;
};

export function lerFiltrosAuditoria(sp: Parametros): FiltrosAuditoria {
  const s = (nome: string) => textoDe(sp, nome);
  const entidade = s("entidade");
  const acao = s("acao");
  return {
    usuario: ehUuid(s("usuario")) ? s("usuario") : undefined,
    entidade: ehChaveDe(ENTIDADES_AUDITADAS, entidade) ? entidade : undefined,
    acao: ehChaveDe(ACOES_AUDITADAS, acao) ? acao : undefined,
    de: ehData(s("de")) ? s("de") : undefined,
    ate: ehData(s("ate")) ? s("ate") : undefined,
    registro: ehUuid(s("registro")) ? s("registro") : undefined,
    origem: s("origem") === "banco" ? "banco" : undefined,
    pagina: lerPagina(sp.pagina),
  };
}

const COLUNAS = "id, acao, entidade, registro_id, valor_anterior, valor_novo, created_at, user_id, usuario:profiles(nome), origem, autor_nome" as const;
/** Banco sem a migração 0373: a trilha não guarda o nome de quem fez nem o registro automático. */
const COLUNAS_ANTIGAS = COLUNAS.replace(", origem, autor_nome", "") as typeof COLUNAS;
const semColuna = (e: unknown) => e instanceof Error && (e.cause as { code?: string } | undefined)?.code === "42703";

/** `completa`: o banco já guarda o nome de quem fez e o registro automático (migração 0373). */
export async function listarAuditoria(f: FiltrosAuditoria) {
  const supabase = await createClient();
  const buscar = (completa: boolean) =>
    lerLista((de, ate) => {
      let consulta = supabase.from("audit_logs").select(completa ? COLUNAS : COLUNAS_ANTIGAS, { count: "exact" });
      if (completa) consulta = f.origem ? consulta.eq("origem", f.origem) : consulta.is("origem", null);
      // quem foi excluído perde o vínculo (user_id), mas o código dele fica em autor_id
      if (f.usuario) consulta = completa ? consulta.or(`user_id.eq.${f.usuario},autor_id.eq.${f.usuario}`) : consulta.eq("user_id", f.usuario);
      if (f.entidade) consulta = consulta.eq("entidade", f.entidade);
      if (f.acao) consulta = consulta.eq("acao", f.acao);
      if (f.registro) consulta = consulta.eq("registro_id", f.registro);
      if (f.de) consulta = consulta.gte("created_at", limitesDoPeriodo(f.de, f.de).inicio);
      if (f.ate) consulta = consulta.lt("created_at", limitesDoPeriodo(f.ate, f.ate).fim);
      return consulta.order("created_at", { ascending: false }).order("id").range(de, ate);
    }, f.pagina, TAMANHO_PAGINA);
  const [r, completa] = await buscar(true).then((l) => [l, true] as const, async (e: unknown) => {
    if (!semColuna(e)) throw e;
    return [await buscar(false), false] as const;
  });
  return { itens: r.linhas, total: r.total, pagina: r.pagina, paginas: r.paginas, completa };
}

/** Pessoas do filtro: os usuários de hoje e os excluídos, que a linha da exclusão guarda pelo nome. */
export async function listarAutoresAuditoria() {
  const supabase = await createClient();
  const [usuarios, exclusoes] = await Promise.all([
    lerTudo((de, ate) => supabase.from("profiles").select("id, nome").order("nome").order("id").range(de, ate)),
    lerTudo((de, ate) => supabase.from("audit_logs").select("registro_id, valor_anterior").eq("entidade", "profiles").eq("acao", "excluir").order("created_at").order("id").range(de, ate)),
  ]);
  const autores = new Map(usuarios.map((u) => [u.id, { ...u, excluido: false }]));
  for (const { registro_id: id, valor_anterior: v } of exclusoes) {
    const nome = v && typeof v === "object" && !Array.isArray(v) ? v.nome : null;
    if (id && !autores.has(id) && typeof nome === "string") autores.set(id, { id, nome, excluido: true });
  }
  return [...autores.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}
