import Link from "next/link";
import { STATUS_CHAMADO_LABEL } from "@/lib/chamados/rotulos";
import { linkChamados } from "@/lib/chamados/situacoes";
import { ACOES_AUDITADAS, listarAuditoria } from "@/lib/data/auditoria";
import { criarLeitor } from "@/lib/data/consulta";
import { chamadosPassadosDaFicha } from "@/lib/data/ficha-filial-abas";
import { formatarData, formatarDataHora, pluralizar } from "@/lib/formatos";
import { rotuloCompetencia } from "@/lib/rh/competencia";
import { Bloco } from "./bloco";

export async function AbaHistorico({ filialId, chamados, alteracoes }: { filialId: string; chamados: boolean; alteracoes: boolean }) {
  const { ler } = criarLeitor("filial 360, histórico");
  const [passado, trilha] = await Promise.all([chamados ? ler("chamados", () => chamadosPassadosDaFicha(filialId)) : null, alteracoes ? ler("alterações", () => listarAuditoria({ registro: filialId, pagina: 1 })) : null]);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {chamados && (
        <>
          <Bloco
            titulo="O que mais se repete"
            descricao={passado ? `${pluralizar(passado.total, "chamado", "chamados")} desde ${rotuloCompetencia(passado.desde.slice(0, 7))}, sem os cancelados. Conta só os que você pode ver.` : undefined}
            oque="os chamados do ano"
            dados={passado ? passado.assuntos : null}
            vazio="Nenhum chamado desta loja no período."
          >
            {(l) => (
              <ul className="divide-y border-t">
                {l.map(([nome, n]) => (
                  <li key={nome} className="flex justify-between gap-3 px-5 py-2 text-sm">
                    <span>{nome}</span>
                    <span className="tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
            )}
          </Bloco>
          <Bloco
            titulo="Chamados encerrados"
            descricao="Os 10 abertos mais recentemente."
            origem={{ href: linkChamados({ situacao: "encerrados", filial: filialId }), texto: "Ver todos" }}
            oque="os chamados encerrados"
            dados={passado ? passado.encerrados : null}
            vazio="Nenhum chamado encerrado desta loja."
          >
            {(l) => (
              <ul className="divide-y border-t">
                {l.map((c) => (
                  <li key={c.id} className="px-5 py-2.5 text-sm">
                    <Link href={`/chamados/${c.id}`} className="font-medium hover:underline">
                      {c.titulo}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      #{c.numero} · aberto em {formatarData(c.created_at)} · {STATUS_CHAMADO_LABEL[c.status].toLowerCase()}
                      {c.status === "resolvido" && c.resolved_at ? ` em ${formatarData(c.resolved_at)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Bloco>
        </>
      )}
      {alteracoes && (
        <Bloco
          titulo="Alterações no cadastro"
          origem={{ href: `/configuracoes/auditoria?registro=${filialId}`, texto: "Ver na Auditoria" }}
          oque="as alterações do cadastro"
          dados={trilha ? trilha.itens.slice(0, 10) : null}
          vazio="Nenhuma alteração registrada no cadastro desta loja."
        >
          {(l) => (
            <ul className="divide-y border-t">
              {l.map((a) => (
                <li key={a.id} className="flex justify-between gap-3 px-5 py-2.5 text-sm">
                  <span>
                    {a.usuario?.nome ?? a.autor_nome ?? "Sistema"} <span className="text-muted-foreground">{(ACOES_AUDITADAS[a.acao] ?? a.acao).toLowerCase()} o cadastro</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatarDataHora(a.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Bloco>
      )}
    </div>
  );
}
