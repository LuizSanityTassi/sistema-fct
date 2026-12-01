import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Status } from "@/components/layout/status";
import { dataHoraBrasil } from "@/lib/auditoria/checklist";
import { exigirAcesso } from "@/lib/auth/session";
import { listarAuditoriasEstoque } from "@/lib/data/auditoria-estoque";
import { EntrarComCodigo } from "../entrar-codigo";

export const metadata = { title: "Contagem de estoque" };

/** Entrada da contagem (link e QR Code da auditoria): qualquer pessoa logada entra com o código. */
export default async function EntrarContagemPage({ searchParams }: PageProps<"/auditoria/estoque/contagem">) {
  const [, sp] = await Promise.all([exigirAcesso("/auditoria/estoque/contagem"), searchParams]);
  const codigo = (typeof sp.c === "string" ? sp.c : "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  const abertas = await listarAuditoriasEstoque({ soAbertas: true, limite: 20 });
  return (
    <>
      <PageHeader eyebrow="Auditoria de estoque" titulo="Contagem de estoque" descricao="Digite o código da auditoria que o auditor passou e comece a contar com a câmera do celular." />
      <div className="grid max-w-3xl gap-4 md:grid-cols-2">
        <EntrarComCodigo codigoInicial={codigo} />
        {abertas.length > 0 && (
          <section className="rounded-xl border bg-card">
            <h2 className="border-b px-5 py-3 text-sm font-semibold">Suas contagens em andamento</h2>
            <ul className="divide-y">
              {abertas.map((a) => (
                <li key={a.id}>
                  <Link href={`/auditoria/estoque/contagem/${a.id}`} className="flex items-center justify-between gap-2 px-5 py-3 text-sm hover:bg-muted/50">
                    <span>
                      <span className="font-mono text-xs">{a.filial?.codigo}</span> {a.filial?.nome}
                      <span className="block text-xs text-muted-foreground">
                        {dataHoraBrasil(a.criado_em)} · código {a.codigo}
                      </span>
                    </span>
                    <Status tom="info">Continuar</Status>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
