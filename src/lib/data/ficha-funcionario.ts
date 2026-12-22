// Ficha 360° do funcionário (servidor): junta o que os outros módulos sabem da pessoa — documentos, ASO, folha,
// quebras de caixa, equipamentos, usuário do sistema e histórico. Cada leitura passa pela RLS: gerente vê só o que
// a regra dele permite (sem salário, sem folha); admin e RH veem tudo. Leitura que falha volta null e entra em `falhas`.
import { criarLeitor, dados, lerTudo } from "@/lib/data/consulta";
import { INICIO_OPERACAO } from "@/lib/operacao";
import { asoDoFuncionario } from "@/lib/rh/aso";
import type { AppRole } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { hojeBrasil } from "@/lib/validacao/datas";
import { listarAsoDoFuncionario, listarDocumentosDoFuncionario } from "./documentos";

export const ITENS_DESLIGAMENTO = [
  { item: "equipamentos", rotulo: "Recolher equipamentos (notebook, celular, crachá)" },
  { item: "acessos", rotulo: "Revogar acessos aos sistemas (Trier, e-mail, Omie…)" },
  { item: "documentos", rotulo: "Conferir documentos da rescisão" },
  { item: "folha", rotulo: "Conferir os lançamentos da folha do mês da saída" },
  { item: "gestor", rotulo: "Avisar o gestor da loja" },
] as const;
export type ItemDesligamento = (typeof ITENS_DESLIGAMENTO)[number]["item"];

export async function carregarFicha360(employeeId: string, papel: AppRole) {
  const supabase = await createClient();
  const rh = papel === "admin" || papel === "rh";
  const { falhas, ler } = criarLeitor("ficha do funcionário");
  const [documentos, asos, quebras, ativos, usuario, lancamentos, observacoes, checklist, historico] = await Promise.all([
    ler("documentos", () => listarDocumentosDoFuncionario(employeeId)),
    ler("ASO", () => listarAsoDoFuncionario(employeeId)),
    ler("quebras de caixa", () =>
      lerTudo((de, ate) =>
        supabase
          .from("caixa_diferencas")
          .select("id, dia, numero_caixa, origem, descricao, diferenca, valor_quebra, andamento, competencia, filial:branches!caixa_diferencas_branch_id_fkey(codigo)")
          .eq("employee_id", employeeId)
          .eq("classe", "quebra")
          .gte("dia", INICIO_OPERACAO)
          .order("dia", { ascending: false })
          .order("id")
          .range(de, ate),
      ),
    ),
    ler("equipamentos", () => dados(supabase.from("it_assets").select("id, tipo, descricao, patrimonio, numero_serie, status, filial:branches(codigo)").eq("responsavel_employee_id", employeeId).eq("ativo", true))),
    // embrulhado: "sem login" (null) não pode se confundir com "não deu para consultar"
    ler("usuário do sistema", async () => ({ perfil: await dados(supabase.from("profiles").select("id, nome, email, papel, ativo, ultimo_acesso").eq("employee_id", employeeId).maybeSingle()) })),
    rh
      ? ler("lançamentos da folha", () =>
          lerTudo((de, ate) =>
            supabase.from("folha_lancamentos").select("competencia, valor, origem, evento:folha_eventos(nome, unidade, ordem)").eq("employee_id", employeeId).order("competencia", { ascending: false }).order("id").range(de, ate),
          ),
        )
      : [],
    rh ? ler("observações da folha", () => dados(supabase.from("folha_observacoes").select("competencia, texto, pendente").eq("employee_id", employeeId).order("competencia", { ascending: false }))) : [],
    rh ? ler("checklist do desligamento", () => dados(supabase.from("rh_desligamento_checklist").select("item, feito_por_nome, feito_em").eq("employee_id", employeeId))) : [],
    rh ? ler("histórico", () => dados(supabase.rpc("rh_historico_funcionario", { p_employee: employeeId }))) : [],
  ]);

  const hoje = hojeBrasil();
  const aso = asos && asoDoFuncionario(asos, hoje);

  // lançamentos da folha agrupados por mês
  const porMes = new Map<string, { evento: string; unidade: string; ordem: number; valor: number; origem: string }[]>();
  for (const l of lancamentos ?? []) {
    const ev = l.evento;
    const lista = porMes.get(l.competencia) ?? [];
    lista.push({ evento: ev?.nome ?? "Evento", unidade: ev?.unidade ?? "valor", ordem: ev?.ordem ?? 0, valor: Number(l.valor), origem: l.origem });
    porMes.set(l.competencia, lista);
  }
  const obsPorMes = new Map((observacoes ?? []).map((o) => [o.competencia, o]));
  const meses = [...new Set([...porMes.keys(), ...obsPorMes.keys()])].sort().reverse();
  const folhaPorMes = meses.map((m) => ({ competencia: m, eventos: (porMes.get(m) ?? []).sort((a, b) => a.ordem - b.ordem), observacao: obsPorMes.get(m) ?? null }));

  return {
    rh,
    falhas,
    documentos,
    asos,
    aso,
    quebras,
    quebrasAbertas: quebras && quebras.filter((q) => q.andamento === "pendente" || q.andamento === "justificada").length,
    ativos,
    usuario,
    /** null se os lançamentos não puderam ser lidos. */
    folhaPorMes: lancamentos && folhaPorMes,
    checklist: checklist && new Map(checklist.map((c) => [c.item, c])),
    historico,
  };
}
