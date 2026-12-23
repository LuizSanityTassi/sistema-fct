import { notFound, redirect } from "next/navigation";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { listarCategorias, listarUnidadesFinanceiro, mesFechado, obterLancamento } from "@/lib/data/financeiro";
import { podeExcluirLancamento, podeLancar } from "@/lib/financeiro/permissoes";
import { ORIGEM_FIN_LABEL } from "@/lib/financeiro/rotulos";
import { formatarData, formatarDataHora } from "@/lib/formatos";
import { rotuloCompetencia } from "@/lib/rh/competencia";
import { excluirLancamento, salvarLancamento } from "../../actions";
import { LancamentoForm } from "../../lancamento-form";
import { Aviso } from "@/components/layout/aviso";

export const metadata = { title: "Editar lançamento" };

export default async function EditarLancamentoPage({ params }: PageProps<"/financeiro/lancamentos/[id]/editar">) {
  const [sessao, { id }] = await Promise.all([exigirAcesso("/financeiro/lancamentos"), params]);
  if (!podeLancar(sessao.papel)) redirect("/financeiro/lancamentos");
  const l = await obterLancamento(id);
  if (!l) notFound();
  const competencia = l.competencia.trim();
  const [unidades, categorias, fechado] = await Promise.all([listarUnidadesFinanceiro(), listarCategorias(), mesFechado(competencia)]);
  const admin = sessao.papel === "admin";
  const bloqueado = fechado && !admin;
  const voltar = `/financeiro/lancamentos?competencia=${competencia}`;

  return (
    <>
      <PageHeader
        titulo={bloqueado ? "Lançamento" : "Editar lançamento"}
        descricao={`${l.unidade?.codigo ?? ""} ${l.unidade?.nome ?? ""} · ${formatarData(l.data)} · origem ${ORIGEM_FIN_LABEL[l.origem]}${l.legado_id ? ` · nº ${l.legado_id} no sistema anterior` : ""}`}
        acoes={
          podeExcluirLancamento(sessao.papel) && !bloqueado ? (
            <ConfirmarAcao
              titulo="Excluir lançamento?"
              descricao="O registro sai das somas e das telas. A auditoria guarda o que foi excluído e por quem."
              rotuloBotao="Excluir"
              rotuloConfirmar="Excluir"
              variant="destructive"
              action={excluirLancamento}
              campos={{ id: l.id }}
            />
          ) : undefined
        }
      />

      {fechado && (
        <Aviso tom="atencao" className="mb-4">
          <p>
            A competência {rotuloCompetencia(competencia)} está fechada.{" "}
            {admin ? "Como administrador, você ainda pode alterar; a mudança fica na auditoria." : "Somente leitura: peça ao administrador para reabrir o mês."}
          </p>
        </Aviso>
      )}

      <LancamentoForm
        action={salvarLancamento.bind(null, l.id)}
        unidades={unidades.filter((u) => u.ativo || u.id === l.branch_id)}
        categorias={categorias}
        valores={{ branch_id: l.branch_id, tipo: l.tipo, categoria_id: l.categoria_id, valor: l.valor, data: l.data, descricao: l.descricao }}
        voltarPara={voltar}
        somenteLeitura={bloqueado}
      />

      <p className="mt-4 text-xs text-muted-foreground">
        Registrado {l.autor?.nome ? `por ${l.autor.nome} ` : ""}em {formatarDataHora(l.created_at)}
        {l.updated_at !== l.created_at ? ` · última alteração ${formatarDataHora(l.updated_at)}` : ""}.
      </p>
    </>
  );
}
