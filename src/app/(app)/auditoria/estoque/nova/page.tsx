import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { lojasAuditaveis } from "@/lib/data/auditoria-lojas";
import { NovaAuditoriaEstoqueForm } from "./nova-form";

export const metadata = { title: "Nova auditoria de estoque" };

export default async function NovaAuditoriaEstoquePage() {
  await exigirAcesso("/auditoria/estoque");
  const lojas = await lojasAuditaveis();
  return (
    <>
      <PageHeader
        eyebrow="Auditoria de estoque"
        titulo="Nova auditoria de estoque"
        descricao="Escolha a filial, importe o arquivo de estoque exportado da Trier e confira as colunas. Depois é só passar o código para a equipe."
      />
      {lojas.length === 0 ? (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Só quem audita a loja (administrador, financeiro ou coordenador da regional) cria auditoria de estoque.</p>
      ) : (
        <NovaAuditoriaEstoqueForm lojas={lojas.map((l) => ({ id: l.id, codigo: l.codigo, nome: l.nome }))} />
      )}
    </>
  );
}
