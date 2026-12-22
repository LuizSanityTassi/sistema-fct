// Números do painel. Tudo passa pelo RLS: cada papel vê só o que pode (gerente e usuário, a própria unidade; folha e salários,
// só admin e RH). Cada bloco é lido à parte: o que falhar volta null, e a tela mostra que não deu para consultar em vez de zero.
import { filtrarSituacao, PRIORIDADES_URGENTES } from "@/lib/chamados/situacoes";
import { painelAso } from "@/lib/data/aso";
import { contar, criarLeitor, dados, lerTudo } from "@/lib/data/consulta";
import { competenciaAtual } from "@/lib/rh/competencia";
import { createClient } from "@/lib/supabase/server";

type StatusFuncionario = "ativo" | "afastado" | "ferias" | "desligado";

export async function carregarDashboard({ incluirRh, incluirFolha, incluirChamados }: { incluirRh: boolean; incluirFolha: boolean; incluirChamados: boolean }) {
  const supabase = await createClient();
  const { ler } = criarLeitor("dashboard");
  const competencia = competenciaAtual();
  const tickets = () => supabase.from("tickets").select("id", { count: "exact", head: true });

  const [funcionarios, unidadesAtivas, chamados, chamadosUrgentes, aso, folha] = await Promise.all([
    incluirRh
      ? ler("funcionários", async () => {
          const linhas = await lerTudo<{ status: StatusFuncionario; branches: { regional: string | null } | null }>((de, ate) =>
            supabase.from("employees").select("status, branches!employees_branch_id_fkey(regional)").neq("status", "desligado").order("id").range(de, ate),
          );
          const porStatus = { ativo: 0, afastado: 0, ferias: 0 };
          const regionais = new Map<string, number>();
          for (const { status, branches } of linhas) {
            if (status !== "desligado") porStatus[status] += 1;
            const regional = branches?.regional ?? "Sem regional";
            regionais.set(regional, (regionais.get(regional) ?? 0) + 1);
          }
          return { ...porStatus, emAtividade: linhas.length, regionais: [...regionais].sort((a, b) => b[1] - a[1]) };
        })
      : null,
    ler("unidades", () => contar(supabase.from("branches").select("id", { count: "exact", head: true }).eq("ativo", true))),
    incluirChamados
      ? ler("chamados", async () => {
          const [abertos, semResponsavel, urgentes] = await Promise.all([
            contar(filtrarSituacao(tickets(), "abertos")),
            contar(filtrarSituacao(tickets(), "sem_responsavel")),
            contar(filtrarSituacao(tickets(), "abertos").in("prioridade", PRIORIDADES_URGENTES)),
          ]);
          return { abertos, semResponsavel, urgentes };
        })
      : null,
    incluirChamados
      ? ler("chamados urgentes", () =>
          dados(
            filtrarSituacao(supabase.from("tickets").select("id, numero, titulo, prioridade, status, created_at, unidade:branches(codigo)"), "abertos")
              .in("prioridade", PRIORIDADES_URGENTES)
              .order("created_at")
              .order("id")
              .limit(6),
          ),
        )
      : null,
    incluirRh ? ler("ASO", () => painelAso()) : null,
    incluirFolha
      ? ler("folha", async () => {
          const linhas = await lerTudo((de, ate) => supabase.from("payroll_records").select("status, valor_liquido").eq("competencia", competencia).order("id").range(de, ate));
          const r = { total: linhas.length, rascunho: 0, fechada: 0, paga: 0, liquido: 0 };
          let centavos = 0; // em centavos: somar reais quebrados acumula erro de arredondamento
          for (const l of linhas) {
            r[l.status] += 1;
            centavos += Math.round(Number(l.valor_liquido) * 100);
          }
          return { ...r, liquido: centavos / 100 };
        })
      : null,
  ]);

  return { competencia, funcionarios, unidadesAtivas, chamados, chamadosUrgentes, aso, folha };
}
