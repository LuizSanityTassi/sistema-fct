import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { PageHeader } from "@/components/layout/page-header";
import { Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { exigirAcesso } from "@/lib/auth/session";
import { dados } from "@/lib/data/consulta";
import { carregarRecursos, type MudancaRecurso } from "@/lib/data/recursos";
import { formatarDataHora, pluralizar } from "@/lib/formatos";
import { RECURSOS, ROTULO_SITUACAO, type SituacaoRecurso } from "@/lib/recursos";
import { createClient } from "@/lib/supabase/server";
import type { Tom } from "@/lib/tons";
import { mudarRecurso } from "./actions";
import { CamposRecurso } from "./campos-recurso";

export const metadata = { title: "Recursos" };

const TOM: Record<SituacaoRecurso, Tom> = { ligado: "sucesso", teste: "info", desligado: "neutro" };
const oQueMudou = (m: MudancaRecurso) => `${ROTULO_SITUACAO[m.situacao]}${m.filiais.length ? ` em ${m.filiais.join(", ")}` : ""}`;

export default async function RecursosPage() {
  await exigirAcesso("/configuracoes/recursos");
  const supabase = await createClient();
  const [recursos, lojas] = await Promise.all([carregarRecursos(), dados(supabase.from("branches").select("id, codigo, nome, ativo").order("codigo"))]);
  const codigo = new Map(lojas.map((l) => [l.id, l.codigo]));
  const areas = [...new Set(recursos.map((r) => RECURSOS[r.recurso].area))];
  const quantos = (s: SituacaoRecurso) => recursos.filter((r) => r.situacao === s).length;

  return (
    <>
      <PageHeader
        eyebrow="Administração"
        titulo="Recursos"
        descricao="O que já está pronto e espera uma decisão da empresa. Ligar vale na hora; desligar volta ao que era, sem apagar nada."
      />
      <p className="mb-4 text-sm text-muted-foreground">
        {pluralizar(quantos("ligado"), "ligado", "ligados")} · {quantos("teste")} em teste · {pluralizar(quantos("desligado"), "desligado", "desligados")}
      </p>
      <div className="space-y-6">
        {areas.map((area) => (
          <Painel key={area} titulo={area}>
            <ul className="divide-y border-t">
              {recursos
                .filter((r) => RECURSOS[r.recurso].area === area)
                .map(({ recurso, situacao, filiais, alteradoEm, historico }) => {
                  const d = RECURSOS[recurso];
                  const ultima = historico[0];
                  const detalhes: [string, string][] = [
                    ["Quem sente", d.impacto],
                    ["Onde vale", d.alcance],
                    ["Depende de", d.depende],
                    ["Para voltar atrás", d.voltar],
                    ["Última alteração", ultima ? `${formatarDataHora(ultima.quando)}, por ${ultima.quem}` : alteradoEm ? `${formatarDataHora(alteradoEm)}, sem registro de quem mudou` : "Nunca foi mudado"],
                  ];
                  return (
                    <li key={recurso} className="px-5 py-4 text-sm">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
                        <div className="max-w-2xl">
                          <h3 className="flex flex-wrap items-center gap-2 font-semibold">
                            {d.nome}
                            <Status tom={TOM[situacao]}>{situacao === "teste" ? `Em teste: ${filiais.map((f) => codigo.get(f) ?? "filial excluída").join(", ")}` : ROTULO_SITUACAO[situacao]}</Status>
                            {d.aprovacao && <span className="text-xs font-normal text-muted-foreground">precisa do ok do {d.aprovacao}</span>}
                          </h3>
                          <p className="mt-1.5">
                            <span className="font-medium">Hoje: </span>
                            {situacao === "ligado" ? d.ligado : d.desligado}
                          </p>
                          <p className="mt-1 text-muted-foreground">
                            <span className="font-medium">{situacao === "ligado" ? "Se desligar: " : situacao === "teste" ? "Nas filiais em teste: " : "Se ligar: "}</span>
                            {situacao === "ligado" ? d.desligado : d.ligado}
                          </p>
                          {situacao !== "ligado" && (
                            <p className="mt-1 text-muted-foreground">
                              <span className="font-medium">Antes de ligar: </span>
                              {d.antes}
                            </p>
                          )}
                          {d.previa && (
                            <Link href={d.previa.href} className="mt-2 inline-flex items-center gap-1 font-medium text-fct-red-dark underline-offset-4 hover:underline">
                              {d.previa.rotulo}
                              <ArrowRight className="size-3.5" aria-hidden />
                            </Link>
                          )}
                        </div>
                        <ConfirmarAcao titulo={d.nome} descricao="Escolha como o recurso deve ficar. A mudança vale na hora." rotuloBotao="Mudar" rotuloAcessivel={`Mudar: ${d.nome}`} rotuloConfirmar="Salvar" action={mudarRecurso} campos={{ recurso }}>
                          <CamposRecurso
                            id={recurso}
                            atual={situacao}
                            filiais={d.porFilial ? lojas.filter((l) => l.ativo || filiais.includes(l.id)) : undefined}
                            emTeste={filiais}
                            aprovacao={d.aprovacao}
                            textos={{ ligado: d.ligado, desligado: d.desligado }}
                          />
                        </ConfirmarAcao>
                      </div>
                      <details className="group mt-3">
                        <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                          <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
                          Detalhes e histórico
                        </summary>
                        <dl className="mt-3 grid gap-x-6 gap-y-2 border-l-2 pl-4 sm:grid-cols-[9rem_1fr]">
                          {detalhes.map(([rotulo, valor]) => (
                            <div key={rotulo} className="sm:contents">
                              <dt className="text-muted-foreground">{rotulo}</dt>
                              <dd>{valor}</dd>
                            </div>
                          ))}
                          {historico.length > 0 && (
                            <div className="sm:contents">
                              <dt className="text-muted-foreground">Histórico</dt>
                              <dd>
                                <ol className="space-y-2">
                                  {historico.map((m) => (
                                    <li key={`${m.quando}-${m.situacao}`}>
                                      <span className="font-medium">{oQueMudou(m)}</span>, {formatarDataHora(m.quando)}, por {m.quem}
                                      {m.aprovadoPor && `. Aprovado por ${m.aprovadoPor}`}
                                      {m.motivo && `. Motivo: ${m.motivo}`}
                                    </li>
                                  ))}
                                </ol>
                              </dd>
                            </div>
                          )}
                        </dl>
                      </details>
                    </li>
                  );
                })}
            </ul>
          </Painel>
        ))}
      </div>
    </>
  );
}
