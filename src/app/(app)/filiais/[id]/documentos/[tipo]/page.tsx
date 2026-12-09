import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { obterDocumentoFilial } from "@/lib/data/filial-documentos";
import { obterFilial } from "@/lib/data/filiais";
import { ehTipoDocumento, ROTULO_DOCUMENTO } from "@/lib/filiais/documentos";
import { DocumentoForm } from "./documento-form";

export const metadata = { title: "Alvará / licença" };

export default async function DocumentoFilialPage({ params }: PageProps<"/filiais/[id]/documentos/[tipo]">) {
  const [sessao, { id, tipo }] = await Promise.all([exigirAcesso("/filiais"), params]);
  if (sessao.papel !== "admin") redirect(`/filiais/${id}?aba=documentos`);
  if (!ehTipoDocumento(tipo)) notFound();
  const filial = await obterFilial(id);
  if (!filial) notFound();
  const doc = await obterDocumentoFilial(id, tipo);

  return (
    <>
      <PageHeader eyebrow={`${filial.codigo} — ${filial.nome}`} titulo={ROTULO_DOCUMENTO[tipo]} descricao="Situação, número e datas do documento. O sistema avisa 60 dias antes do vencimento." />
      <DocumentoForm
        branchId={filial.id}
        tipo={tipo}
        valores={{ andamento: doc?.andamento ?? "emitido", numero: doc?.numero ?? null, emissao: doc?.emissao ?? null, vencimento: doc?.vencimento ?? null, observacao: doc?.observacao ?? null }}
        anexo={doc?.anexo_path ? { id: doc.id, nome: doc.anexo_nome ?? "arquivo" } : null}
        voltarPara={`/filiais/${filial.id}?aba=documentos`}
      />
    </>
  );
}
