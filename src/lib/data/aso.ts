// ASO por funcionário (servidor): uma linha por pessoa em atividade, com o exame que vale. A RLS decide quem aparece (Admin e
// RH veem todos; o gerente, a própria loja). Cartões, lista, painel e central de pendências leem daqui.
import { ehUuid } from "@/lib/data/filiais";
import { lerTudo } from "@/lib/data/consulta";
import { asoDoFuncionario, lerSituacaoAso, ORDEM_ASO, type SituacaoAso } from "@/lib/rh/aso";
import { ASO_TIPO_LABEL, type TipoAso } from "@/lib/rh/rotulos";
import { createClient } from "@/lib/supabase/server";
import { hojeBrasil } from "@/lib/validacao/datas";
import { ehChaveDe, lerPagina, textoDe, type Parametros } from "@/lib/validacao/parametros";

export const TAMANHO_PAGINA = 25;

export type FiltrosAso = { q?: string; filial?: string; tipo?: TipoAso; situacao: SituacaoAso | "todos"; pagina: number };

export function lerFiltrosAso(sp: Parametros): FiltrosAso {
  const [filial, tipo] = [textoDe(sp, "filial"), textoDe(sp, "tipo")];
  return {
    q: textoDe(sp, "q") || undefined,
    filial: ehUuid(filial) ? filial : undefined,
    tipo: ehChaveDe(ASO_TIPO_LABEL, tipo) ? tipo : undefined,
    situacao: lerSituacaoAso(textoDe(sp, "situacao")),
    pagina: lerPagina(sp.pagina),
  };
}

type Funcionario = { id: string; nome: string; status: string; branch_id: string | null; branches: { id: string; codigo: string; nome: string } | null };
type Exame = { id: string; employee_id: string; tipo: TipoAso; data_realizacao: string | null; data_validade: string | null; storage_path: string | null; observacoes: string | null; created_at: string };

/** Todos os funcionários em atividade com a situação do ASO, do mais urgente para o que está em dia. */
async function lerSituacoes() {
  const supabase = await createClient();
  const [funcionarios, exames] = await Promise.all([
    lerTudo<Funcionario>((de, ate) => supabase.from("employees").select("id, nome, status, branch_id, branches!employees_branch_id_fkey(id, codigo, nome)").neq("status", "desligado").order("id").range(de, ate)),
    lerTudo<Exame>((de, ate) =>
      supabase
        .from("employee_aso")
        .select("id, employee_id, tipo, data_realizacao, data_validade, storage_path, observacoes, created_at, employees!inner(status)")
        .eq("ativo", true)
        .neq("employees.status", "desligado")
        .order("id")
        .range(de, ate),
    ),
  ]);
  const porPessoa = new Map<string, Exame[]>();
  for (const e of exames) porPessoa.set(e.employee_id, [...(porPessoa.get(e.employee_id) ?? []), e]);
  const hoje = hojeBrasil();
  return funcionarios
    .map((funcionario) => {
      const dele = porPessoa.get(funcionario.id) ?? [];
      const { codigo, exame } = asoDoFuncionario(dele, hoje);
      return { funcionario, situacao: codigo, exame, anteriores: Math.max(0, dele.length - 1) };
    })
    .sort(
      (a, b) =>
        ORDEM_ASO.indexOf(a.situacao) - ORDEM_ASO.indexOf(b.situacao) ||
        (a.exame?.data_validade ?? "").localeCompare(b.exame?.data_validade ?? "") ||
        a.funcionario.nome.localeCompare(b.funcionario.nome, "pt-BR"),
    );
}

export type LinhaAso = Awaited<ReturnType<typeof lerSituacoes>>[number];
export type ResumoAso = Record<SituacaoAso, number>;

function resumir(linhas: LinhaAso[]): ResumoAso {
  const r: ResumoAso = { vencido: 0, sem_aso: 0, vencendo: 0, sem_validade: 0, valido: 0 };
  for (const l of linhas) r[l.situacao] += 1;
  return r;
}

/** Quantos funcionários em atividade há em cada situação. */
export const resumoAso = async () => resumir(await lerSituacoes());

const semAcento = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** A lista filtrada e os cartões, da mesma leitura. */
export async function carregarAso(f: FiltrosAso) {
  const todas = await lerSituacoes();
  const termo = semAcento(f.q ?? "");
  const lista = todas.filter(
    (l) =>
      (f.situacao === "todos" || l.situacao === f.situacao) &&
      (!f.tipo || l.exame?.tipo === f.tipo) &&
      (!f.filial || l.funcionario.branch_id === f.filial) &&
      (!termo || semAcento(l.funcionario.nome).includes(termo)),
  );
  const paginas = Math.max(1, Math.ceil(lista.length / TAMANHO_PAGINA));
  const pagina = Math.min(f.pagina, paginas);
  return { resumo: resumir(todas), itens: lista.slice((pagina - 1) * TAMANHO_PAGINA, pagina * TAMANHO_PAGINA), total: lista.length, pagina, paginas };
}

/** Para o painel: a contagem e os primeiros que vencem ou já venceram. */
export async function painelAso(quantos = 6) {
  const todas = await lerSituacoes();
  return { resumo: resumir(todas), paraResolver: todas.filter((l) => l.situacao === "vencido" || l.situacao === "vencendo").slice(0, quantos) };
}
