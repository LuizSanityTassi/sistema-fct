import Link from "next/link";
import { Status } from "@/components/layout/status";
import { contarRespostas, dataBrasil, formatarTaxa, lerRespostas, numeroDoc, SITUACOES_CHECKLIST_AUD, SITUACOES_PRECIFICACAO, taxaDivergencia } from "@/lib/auditoria/checklist";
import { SITUACOES_CHECKLIST, TOM_CHECKLIST } from "@/lib/coordenacao/checklist";
import { SITUACAO_ESTOQUE } from "@/lib/data/auditoria-estoque";
import { criarLeitor } from "@/lib/data/consulta";
import { checklistsDaFicha, estoquesDaFicha, precificacoesDaFicha, visitasDaFicha } from "@/lib/data/ficha-filial-abas";
import { formatarData, pluralizar } from "@/lib/formatos";
import type { Tom } from "@/lib/tons";
import { Bloco } from "./bloco";

type Linha = { id: string; href: string; titulo: string; detalhe: string; situacao: { rotulo: string; tom: Tom } };

function Lista({ linhas }: { linhas: Linha[] }) {
  return (
    <ul className="divide-y border-t">
      {linhas.map((l) => (
        <li key={l.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
          <Link href={l.href} className="min-w-0 flex-1 font-medium hover:underline">
            {l.titulo}
            <span className="block text-xs font-normal text-muted-foreground">{l.detalhe}</span>
          </Link>
          <Status tom={l.situacao.tom}>{l.situacao.rotulo}</Status>
        </li>
      ))}
    </ul>
  );
}

const por = (nome: string | null) => (nome ? ` · ${nome}` : "");
const tomDe = (s: string): Tom => (s.startsWith("cancelad") ? "neutro" : s === "em_andamento" ? "info" : "sucesso");

export async function AbaAuditorias({ filialId, auditorias, coordenacao }: { filialId: string; auditorias: boolean; coordenacao: boolean }) {
  const { ler } = criarLeitor("filial 360, auditorias");
  const [checklists, precos, estoques, visitas] = await Promise.all([
    auditorias ? ler("checklists", () => checklistsDaFicha(filialId)) : null,
    auditorias ? ler("precificação", () => precificacoesDaFicha(filialId)) : null,
    auditorias ? ler("estoque", () => estoquesDaFicha(filialId)) : null,
    coordenacao ? ler("visitas", () => visitasDaFicha(filialId)) : null,
  ]);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {coordenacao && (
        <Bloco titulo="Visitas da coordenação" descricao="As 10 mais recentes." origem={{ href: `/coordenacao?filial=${filialId}`, texto: "Ver todas" }} oque="as visitas da coordenação" dados={visitas} vazio="Nenhuma visita registrada nesta loja.">
          {(l) => (
            <Lista
              linhas={l.map((v) => ({
                id: v.id,
                href: `/coordenacao/${v.id}`,
                titulo: `${formatarData(v.data)}${v.media === null ? "" : ` · nota ${Number(v.media).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} de 5`}`,
                detalhe: v.coordenador_nome ?? "Coordenador não informado",
                situacao: { rotulo: SITUACOES_CHECKLIST[v.situacao as keyof typeof SITUACOES_CHECKLIST] ?? v.situacao, tom: TOM_CHECKLIST[v.situacao as keyof typeof TOM_CHECKLIST] ?? "neutro" },
              }))}
            />
          )}
        </Bloco>
      )}
      {auditorias && (
        <>
          <Bloco titulo="Checklist de auditoria" descricao="Os 10 mais recentes." origem={{ href: "/auditoria", texto: "Abrir auditoria" }} oque="os checklists de auditoria" dados={checklists} vazio="Nenhum checklist feito nesta loja.">
            {(l) => (
              <Lista
                linhas={l.map((c) => {
                  const r = contarRespostas(lerRespostas(c.respostas));
                  return {
                    id: c.id,
                    href: `/auditoria/${c.id}`,
                    titulo: `Nº ${numeroDoc(c.numero)} · ${dataBrasil(c.finalizado_em)}`,
                    detalhe: `${r.sim} sim, ${r.nao} não, ${r.regular} regular${por(c.auditor_nome)}`,
                    situacao: { rotulo: SITUACOES_CHECKLIST_AUD[c.situacao as keyof typeof SITUACOES_CHECKLIST_AUD] ?? c.situacao, tom: tomDe(c.situacao) },
                  };
                })}
              />
            )}
          </Bloco>
          <Bloco titulo="Auditoria de precificação" descricao="As 10 mais recentes." origem={{ href: "/auditoria/precificacao", texto: "Abrir precificação" }} oque="as auditorias de precificação" dados={precos} vazio="Nenhuma auditoria de preço nesta loja.">
            {(l) => (
              <Lista
                linhas={l.map((p) => ({
                  id: p.id,
                  href: `/auditoria/precificacao/${p.id}`,
                  titulo: `Nº ${numeroDoc(p.numero)} · ${dataBrasil(p.aberto_em)}`,
                  detalhe: `${p.qtd_verificada ? `${p.qtd_divergente ?? 0} de ${p.qtd_verificada} preços com divergência (${formatarTaxa(taxaDivergencia(p.qtd_divergente, p.qtd_verificada))})` : "Quantidade ainda não informada"}${por(p.auditor_nome)}`,
                  situacao: { rotulo: SITUACOES_PRECIFICACAO[p.situacao as keyof typeof SITUACOES_PRECIFICACAO] ?? p.situacao, tom: tomDe(p.situacao) },
                }))}
              />
            )}
          </Bloco>
          <Bloco titulo="Auditoria de estoque" descricao="As 10 mais recentes." origem={{ href: "/auditoria/estoque", texto: "Abrir estoque" }} oque="as auditorias de estoque" dados={estoques} vazio="Nenhuma contagem de estoque nesta loja.">
            {(l) => (
              <Lista
                linhas={l.map((e) => ({
                  id: e.id,
                  href: `/auditoria/estoque/contagem/${e.id}`,
                  titulo: `${e.setor || "Loja inteira"} · ${dataBrasil(e.criado_em)}`,
                  detalhe: `${pluralizar(e.total_produtos ?? 0, "produto", "produtos")}${por(e.criado_por_nome)}`,
                  situacao: SITUACAO_ESTOQUE[e.situacao] ?? { rotulo: e.situacao, tom: "neutro" },
                }))}
              />
            )}
          </Bloco>
        </>
      )}
    </div>
  );
}
