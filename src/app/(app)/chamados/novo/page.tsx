import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { criarLeitor } from "@/lib/data/consulta";
import { ehUuid } from "@/lib/data/filiais";
import { listarUnidadesParaSelecao } from "@/lib/data/funcionarios";
import { equipamentoParaChamado, equipamentosParaChamado } from "@/lib/data/ti";
import { abrirChamado, equipamentosDaUnidade } from "../actions";
import { ChamadoForm } from "../chamado-form";

export const metadata = { title: "Novo chamado" };

export default async function NovoChamadoPage({ searchParams }: PageProps<"/chamados/novo">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/chamados"), searchParams]);
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k].slice(0, 120) : undefined);
  // equipamento é um campo opcional: se não der para ler, o formulário avisa e o chamado abre sem ele
  const { ler } = criarLeitor("novo chamado");
  const doEndereco = s("equipamento") ?? "";
  const [unidades, equipamento] = await Promise.all([listarUnidadesParaSelecao(), ehUuid(doEndereco) ? ler("o equipamento", () => equipamentoParaChamado(doEndereco)) : null]);
  const filial = equipamento?.branch_id ?? s("filial");
  const unidadePadrao = filial && unidades.some((u) => u.id === filial) ? filial : sessao.branchId;
  const daUnidade = unidadePadrao ? await ler("os equipamentos da unidade", () => equipamentosParaChamado(unidadePadrao)) : [];

  return (
    <>
      <PageHeader
        eyebrow="Chamados"
        titulo="Novo chamado"
        descricao="Descreva o que precisa. O chamado recebe um número e você acompanha cada atualização por aqui."
      />
      <p className="mb-4 text-sm text-muted-foreground">
        Precisa de acesso a um sistema?{" "}
        <Link href="/ti/acessos/novo" className="text-fct-tinta underline">
          Use o formulário de solicitação de acesso
        </Link>
        .
      </p>
      <ChamadoForm
        action={abrirChamado}
        unidades={unidades.filter((u) => u.ativo || u.id === sessao.branchId || u.id === filial)}
        unidadePadrao={unidadePadrao}
        pedido={crypto.randomUUID()}
        inicial={{ titulo: s("titulo"), categoria: s("categoria"), tipo: s("tipo"), equipamento: daUnidade?.find((e) => e.id === equipamento?.id)?.id }}
        equipamentos={{ daUnidade, buscar: equipamentosDaUnidade }}
      />
    </>
  );
}
