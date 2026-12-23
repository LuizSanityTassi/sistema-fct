// Filial 360° (servidor): o que cada módulo sabe da loja — pessoas, financeiro, caixa, folha, conciliação e TI.
// Cada parte só é consultada para quem pode abrir o módulo e passa pela RLS (gerente vê a própria loja). Parte que falhar volta
// null e entra em `falhas`: a tela diz o que não deu para consultar.
import type { Sessao } from "@/lib/auth/session";
import { filtrarSituacao } from "@/lib/chamados/situacoes";
import { contar, criarLeitor, dados, lerTudo } from "@/lib/data/consulta";
import { ajustesParaDecidir } from "@/lib/data/ficha-filial-abas";
import { equipamentosDaFilial } from "@/lib/data/ti";
import { janelaAVencer } from "@/lib/conciliacao/pendencias-link";
import { desdeOInicio, vencimentoMinimoPendencias } from "@/lib/operacao";
import { moduloBloqueado, podeAcessar } from "@/lib/nav";
import { asoDoFuncionario, type ExameAso, type SituacaoAso } from "@/lib/rh/aso";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { hojeBrasil, somarDias, somarMeses } from "@/lib/validacao/datas";

const MESES_FINANCEIRO = 6;
type Resumo = { competencia: string | null; tipo: "receber" | "pagar" | null; total: number | null };

/**
 * A pessoa acompanha esta filial? (private.pode_ver_filial, para os papéis que abrem a ficha.) O cadastro das filiais é aberto a todos,
 * mas a RLS esconde o resto de quem não é da loja: sem esta pergunta a ficha mostraria "0 funcionários" e "nada pendente".
 * As filiais extras da pessoa só o administrador lê, por isso o cliente de serviço, e só com o id dela.
 */
export async function acompanhaFilial(sessao: Pick<Sessao, "id" | "papel" | "branchId" | "regional">, filial: { id: string; regional: string | null }): Promise<boolean> {
  if (sessao.papel !== "gerente" && sessao.papel !== "coordenador") return true;
  if (sessao.branchId === filial.id) return true;
  if (sessao.papel === "coordenador" && sessao.regional && sessao.regional === filial.regional) return true;
  const servico = createAdminClient();
  if (!servico) throw new Error("sem o cliente de serviço para ler as filiais da pessoa");
  return (await contar(servico.from("user_branch_access").select("branch_id", { count: "exact", head: true }).eq("user_id", sessao.id).eq("branch_id", filial.id))) > 0;
}

/** As abas que esta leitura alimenta. As outras (vendas, ponto, manutenção, auditorias, histórico) leem o que é delas. */
export type ParteFicha = "geral" | "pessoas" | "financeiro" | "caixa" | "folha" | "ti";

/** `parte`: a aba aberta. A visão geral lê tudo; as outras, só o que mostram. `null` = nada além do que a pessoa pode ver. */
export async function carregarFicha360Filial(branchId: string, sessao: Pick<Sessao, "papel" | "bloqueios" | "telasExtras">, parte: ParteFicha | null) {
  const { papel, bloqueios } = sessao;
  const supabase = await createClient();
  const { falhas, ler } = criarLeitor("filial 360");
  const aberto = (rota: string) => !moduloBloqueado(rota, bloqueios);
  const pode = (rota: string) => podeAcessar(papel, rota, sessao.telasExtras, bloqueios);
  const quer = (p: ParteFicha) => parte === "geral" || parte === p;
  const doFinanceiro = papel === "admin" || papel === "financeiro";
  const ve = {
    pessoas: ["admin", "rh", "gerente"].includes(papel) && aberto("/rh/funcionarios"),
    financeiro: ["admin", "financeiro", "contador"].includes(papel) && aberto("/financeiro"),
    conciliacao: ["admin", "financeiro", "contador"].includes(papel) && aberto("/conciliacao"),
    // administrador e financeiro veem as quebras pela Diferença de caixa; os outros, pela tela Quebras de caixa
    caixa: ["admin", "financeiro", "rh", "coordenador", "gerente"].includes(papel) && aberto(doFinanceiro ? "/financeiro/diferenca-caixa" : "/caixa"),
    caixaTudo: doFinanceiro,
    folha: (papel === "admin" || papel === "rh") && aberto("/rh/folha"),
    ponto: pode("/ponto/filial"),
    // o coordenador acompanha o ponto, mas não decide os pedidos
    decidePonto: pode("/ponto/filial") && papel !== "coordenador",
    vendas: pode("/vendas"),
    auditorias: pode("/auditoria"),
    coordenacao: pode("/coordenacao"),
    chamados: aberto("/chamados"),
  };
  const hoje = hojeBrasil();
  const ha30 = somarDias(hoje, -30);
  const compAtual = hoje.slice(0, 7);
  const compAnterior = somarMeses(compAtual, -1);

  const [pessoas, financeiro, caixa, conciliacao, folha, ativos, chamados, gestao, ajustesPonto, visitas] = await Promise.all([
    ve.pessoas && quer("pessoas")
      ? ler("funcionários e ASO", async () => {
          const [lista, asos] = await Promise.all([
            lerTudo((de, ate) => supabase.from("employees").select("id, matricula, nome, cargo, data_admissao, status").eq("branch_id", branchId).order("nome").order("id").range(de, ate)),
            lerTudo((de, ate) =>
              supabase
                .from("employee_aso")
                .select("employee_id, data_realizacao, data_validade, created_at, employees!inner(branch_id, status)")
                .eq("ativo", true)
                .eq("employees.branch_id", branchId)
                .neq("employees.status", "desligado")
                .order("id")
                .range(de, ate),
            ),
          ]);
          const examesDe = new Map<string, ExameAso[]>();
          for (const a of asos) examesDe.set(a.employee_id, [...(examesDe.get(a.employee_id) ?? []), a]);
          const situacaoAso = (id: string) => asoDoFuncionario(examesDe.get(id) ?? [], hoje).codigo;
          const porStatus = { ativo: 0, afastado: 0, ferias: 0, desligado: 0 };
          const aso: Record<SituacaoAso, number> = { vencido: 0, sem_aso: 0, vencendo: 0, sem_validade: 0, valido: 0 };
          for (const f of lista) {
            porStatus[f.status] += 1;
            if (f.status !== "desligado") aso[situacaoAso(f.id)] += 1;
          }
          return { lista, porStatus, aso, situacaoAso };
        })
      : null,

    // receitas × despesas dos últimos meses com lançamento: somadas no banco (a loja pode ter mais lançamentos do que cabem numa resposta)
    ve.financeiro && quer("financeiro")
      ? ler("financeiro", async () => {
          const linhas = await lerTudo<Resumo>((de, ate) =>
            supabase.from("fin_resumo_mensal").select("competencia, tipo, total").eq("branch_id", branchId).order("competencia", { ascending: false }).order("tipo").range(de, ate),
          );
          const porComp = new Map<string, { receitas: number; despesas: number }>();
          for (const l of linhas) {
            if (!l.competencia || !l.tipo) continue;
            const x = porComp.get(l.competencia) ?? { receitas: 0, despesas: 0 };
            x[l.tipo === "receber" ? "receitas" : "despesas"] += Number(l.total ?? 0);
            porComp.set(l.competencia, x);
          }
          const meses = [...porComp]
            .sort(([a], [b]) => b.localeCompare(a))
            .slice(0, MESES_FINANCEIRO)
            .map(([competencia, m]) => ({ competencia, ...m, resultado: m.receitas - m.despesas }));
          if (!meses.length) return { meses, topDespesas: [] };
          const [categorias, nomes] = await Promise.all([
            dados(supabase.from("fin_resumo_categoria").select("categoria_id, total").eq("branch_id", branchId).eq("competencia", meses[0].competencia).eq("tipo", "pagar").order("total", { ascending: false }).limit(6)),
            dados(supabase.from("fin_categorias").select("id, nome")),
          ]);
          const nomeDe = new Map(nomes.map((c) => [c.id, c.nome]));
          return { meses, topDespesas: categorias.map((c): [string, number] => [(c.categoria_id && nomeDe.get(c.categoria_id)) || "Sem categoria", Number(c.total ?? 0)]) };
        })
      : null,

    // caixa: últimos 30 dias
    ve.caixa && quer("caixa")
      ? ler("quebras de caixa", async () => {
          const lista = await lerTudo((de, ate) =>
            supabase
              .from("caixa_diferencas")
              .select("id, dia, numero_caixa, origem, nome_operador, diferenca, valor_quebra, classe, andamento")
              .eq("branch_id", branchId)
              .gte("dia", desdeOInicio(ha30))
              .order("dia", { ascending: false })
              .order("id")
              .range(de, ate),
          );
          const quebras = lista.filter((c) => c.classe === "quebra");
          const descontadas = (sinal: 1 | -1) => quebras.filter((q) => Math.sign(Number(q.diferenca)) === sinal && q.andamento !== "abonada").reduce((s, q) => s + Number(q.valor_quebra), 0);
          return {
            caixas: ve.caixaTudo ? lista.length : null,
            quebras: quebras.length,
            abertas: quebras.filter((q) => q.andamento === "pendente" || q.andamento === "justificada").length,
            faltas: descontadas(1),
            sobras: descontadas(-1),
            ultimas: quebras.slice(0, 10),
          };
        })
      : null,

    ve.conciliacao && quer("financeiro")
      ? ler("conciliação", async () => {
          const lista = await lerTudo((de, ate) =>
            supabase
              .from("conc_pendencias")
              .select("chave, problema, beneficiario, valor, vencimento, status")
              .eq("branch_id", branchId)
              .in("status", ["pendente", "em_analise"])
              .gte("vencimento", vencimentoMinimoPendencias())
              .order("vencimento")
              .order("chave")
              .range(de, ate),
          );
          const { ate } = janelaAVencer();
          return { abertas: lista.length, aVencer: lista.filter((p) => p.vencimento && p.vencimento >= hoje && p.vencimento <= ate).length, valor: lista.reduce((s, p) => s + Number(p.valor ?? 0), 0), proximas: lista.slice(0, 8) };
        })
      : null,

    // folha (mês atual e anterior): soma por evento e quantos funcionários com lançamento
    ve.folha && quer("folha")
      ? ler("lançamentos da folha", async () => {
          const [lancamentos, dominio] = await Promise.all([
            lerTudo((de, ate) =>
              supabase
                .from("folha_lancamentos")
                .select("competencia, employee_id, valor, evento:folha_eventos(nome, unidade, ordem)")
                .eq("branch_id", branchId)
                .in("competencia", [`${compAtual}-01`, `${compAnterior}-01`])
                .order("id")
                .range(de, ate),
            ),
            dados(supabase.from("folha_empresas_dominio").select("codigo_dominio").eq("branch_id", branchId).maybeSingle()),
          ]);
          const mes = (competencia: string) => {
            const linhas = lancamentos.filter((l) => l.competencia === `${competencia}-01`);
            const porEvento = new Map<string, { nome: string; unidade: string; ordem: number; total: number }>();
            for (const l of linhas) {
              const nome = l.evento?.nome ?? "Evento";
              const x = porEvento.get(nome) ?? { nome, unidade: l.evento?.unidade ?? "valor", ordem: l.evento?.ordem ?? 0, total: 0 };
              x.total += Number(l.valor);
              porEvento.set(nome, x);
            }
            return { competencia, funcionarios: new Set(linhas.map((l) => l.employee_id)).size, eventos: [...porEvento.values()].sort((a, b) => a.ordem - b.ordem) };
          };
          return { atual: mes(compAtual), anterior: mes(compAnterior), codigoDominio: dominio?.codigo_dominio ?? null };
        })
      : null,

    quer("ti") ? ler("equipamentos", () => equipamentosDaFilial(branchId)) : null,
    ve.chamados && quer("ti")
      ? ler("chamados", () =>
          lerTudo((de, ate) =>
            filtrarSituacao(supabase.from("tickets").select("id, numero, titulo, categoria, prioridade, status, responsavel, created_at, prazo_desde, resolved_at, primeira_resposta_em"), "abertos")
              .eq("branch_id", branchId)
              .order("created_at", { ascending: false })
              .order("id")
              .range(de, ate),
          ),
        )
      : null,

    // gestão: gestor das quebras e gerentes da loja
    parte === "geral" && (ve.caixaTudo || papel === "rh" || papel === "ti")
      ? ler("gestores da loja", async () => {
          type Usuario = { id: string; nome: string; papel: string; branch_id: string | null };
          const [gestor, usuarios] = await Promise.all([
            ve.caixaTudo ? dados(supabase.from("caixa_gestores").select("profile_id").eq("branch_id", branchId).maybeSingle()) : null,
            ve.caixaTudo ? dados(supabase.rpc("caixa_usuarios")) : dados(supabase.from("profiles").select("id, nome, papel, branch_id").eq("ativo", true).eq("branch_id", branchId).in("papel", ["gerente", "lider_loja"])),
          ]);
          const daLoja = (cargo: string) => (usuarios as Usuario[]).filter((u) => u.papel === cargo && u.branch_id === branchId);
          return {
            gestorNome: gestor ? ((usuarios as Usuario[]).find((u) => u.id === gestor.profile_id)?.nome ?? "usuário inativo") : null,
            // gerentes primeiro, depois os líderes de loja (um nível abaixo)
            gerentes: [...daLoja("gerente").map((u) => u.nome), ...daLoja("lider_loja").map((u) => `${u.nome} (líder de loja)`)],
          };
        })
      : null,

    ve.decidePonto && parte === "geral" ? ler("ajustes de ponto", () => ajustesParaDecidir(branchId)) : null,
    ve.coordenacao && parte === "geral"
      ? ler("checklists da coordenação", () => contar(supabase.from("coord_checklists").select("id", { count: "exact", head: true }).eq("branch_id", branchId).eq("situacao", "aguardando")))
      : null,
  ]);

  return { ve, hoje, falhas, pessoas, financeiro, caixa, conciliacao, folha, ativos, chamados, gestao, ajustesPonto, visitas, leGestao: ve.caixaTudo || papel === "rh" || papel === "ti" };
}
