import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { listarGerentesOpcoes, listarUnidadesParaSelecao } from "@/lib/data/funcionarios";
import { valoresDoEnvio } from "@/lib/rh/contratacao";
import { novoCodigoCracha } from "@/lib/rh/cracha";
import { createClient } from "@/lib/supabase/server";
import { salvarFuncionario } from "../actions";
import { FuncionarioForm, type ValoresFuncionario } from "../funcionario-form";

export const metadata = { title: "Novo funcionário" };

export default async function NovoFuncionarioPage({ searchParams }: PageProps<"/rh/funcionarios/novo">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/rh/funcionarios"), searchParams]);
  if (sessao.papel !== "admin" && sessao.papel !== "rh") redirect("/rh/funcionarios?erro=sem_permissao");

  const [unidades, gerentes] = await Promise.all([listarUnidadesParaSelecao(), listarGerentesOpcoes()]);
  const filialInicial = typeof sp.filial === "string" ? sp.filial : null;

  // dados vindos do link de contratação (formulário enviado pela pessoa)
  let vindosDoLink: ValoresFuncionario = {};
  if (typeof sp.contratacao === "string") {
    const supabase = await createClient();
    const { data } = await supabase.from("rh_contratacoes").select("dados, status").eq("id", sp.contratacao).maybeSingle();
    if (data?.status === "enviada" && data.dados && typeof data.dados === "object") vindosDoLink = valoresDoEnvio(data.dados as Record<string, string>) as ValoresFuncionario;
  }

  return (
    <>
      <PageHeader titulo="Novo funcionário" descricao="Admissão de um funcionário em uma unidade." />
      <FuncionarioForm
        action={salvarFuncionario.bind(null, null)}
        unidades={unidades.filter((u) => u.ativo || u.id === filialInicial)}
        gerentes={gerentes}
        valores={{ branch_id: filialInicial, categoria: "Mensalista", tipo_contrato: "clt", horas_mes: 220, ...vindosDoLink }}
        podeSalario
        crachaNovo={novoCodigoCracha()}
        voltarPara="/rh/funcionarios"
      />
    </>
  );
}
