import Link from "next/link";
import { Plus, ScanBarcode } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dataHoraBrasil } from "@/lib/auditoria/checklist";
import { exigirAcesso } from "@/lib/auth/session";
import { listarAuditoriasEstoque, SITUACAO_ESTOQUE } from "@/lib/data/auditoria-estoque";
import { lojasAuditaveis } from "@/lib/data/auditoria-lojas";
import { AbasAuditoria } from "../abas";
import { EntrarComCodigo } from "./entrar-codigo";

export const metadata = { title: "Auditoria de estoque" };

export default async function AuditoriaEstoquePage() {
  const sessao = await exigirAcesso("/auditoria/estoque");
  const [lista, lojas] = await Promise.all([listarAuditoriasEstoque(), lojasAuditaveis()]);
  const podeCriar = lojas.length > 0;

  return (
    <>
      <PageHeader
        eyebrow="Auditoria de lojas"
        titulo="Auditoria de estoque"
        descricao="Contagem do estoque da loja com o código de barras pela câmera do celular, contra o arquivo de estoque da Trier. A equipe entra com o código da auditoria e conta junto; o resultado mostra faltas, sobras e o que não foi contado."
        acoes={
          podeCriar ? (
            <Link href="/auditoria/estoque/nova" className={buttonVariants()}>
              <Plus data-icon="inline-start" />
              Nova auditoria de estoque
            </Link>
          ) : undefined
        }
      />
      <AbasAuditoria ativa="/auditoria/estoque" papel={sessao.papel} extras={sessao.telasExtras} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <EntrarComCodigo />
        <section className="min-w-0 rounded-xl border bg-card">
          {lista.length === 0 ? (
            <EstadoVazio
              icone={ScanBarcode}
              titulo="Nenhuma auditoria de estoque"
              descricao={podeCriar ? "Clique em “Nova auditoria de estoque”, escolha a filial e importe o arquivo de estoque da Trier." : "Quando o auditor abrir uma auditoria de estoque na sua loja, ela aparece aqui."}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Criada em</TableHead>
                  <TableHead>Filial</TableHead>
                  <TableHead className="hidden md:table-cell">Código</TableHead>
                  <TableHead className="hidden md:table-cell">Tipo</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Produtos</TableHead>
                  <TableHead className="hidden lg:table-cell">Responsável</TableHead>
                  <TableHead>Situação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.map((a) => {
                  const s = SITUACAO_ESTOQUE[a.situacao] ?? SITUACAO_ESTOQUE.em_andamento;
                  return (
                    <TableRow key={a.id}>
                      <TableCell className="whitespace-nowrap">
                        <Link href={`/auditoria/estoque/contagem/${a.id}`} className="font-medium underline-offset-2 hover:underline">
                          {dataHoraBrasil(a.criado_em)}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <span className="font-mono text-xs">{a.filial?.codigo}</span> {a.filial?.nome}
                        {a.setor && <span className="block text-xs text-muted-foreground">{a.setor}</span>}
                      </TableCell>
                      <TableCell className="hidden font-mono md:table-cell">{a.codigo}</TableCell>
                      <TableCell className="hidden md:table-cell">{a.modo === "cega" ? "Cega" : "Assistida"}</TableCell>
                      <TableCell className="hidden text-right tabular-nums lg:table-cell">{a.total_produtos.toLocaleString("pt-BR")}</TableCell>
                      <TableCell className="hidden lg:table-cell">{a.criado_por_nome ?? "—"}</TableCell>
                      <TableCell>
                        <Status tom={s.tom}>{s.rotulo}</Status>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </section>
      </div>
    </>
  );
}
