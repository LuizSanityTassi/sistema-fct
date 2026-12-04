// Organograma da empresa (item 6 de "faz os 6 em ordem", 04/12/2026 — ação "Validar organograma" do plano de ação da
// NGV). Montado pelo teclado, ligado aos funcionários do RH e salvo em versões: cada "Salvar" cria uma versão nova e
// as antigas continuam abertas para ver ou voltar. Admin e RH editam; gerente e coordenador veem.
import Link from "next/link";
import { History, Network, UserRoundX, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Indicador, Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { formatarDataHora } from "@/lib/formatos";
import { cobertura, normalizar, type NoOrg } from "@/lib/rh/organograma";
import { createClient } from "@/lib/supabase/server";
import { EditorOrganograma, type FuncOrg } from "./editor";
import { CSS_ORGANOGRAMA, GraficoOrganograma } from "./grafico";
import { ImprimirOrganograma } from "./imprimir";

export const metadata = { title: "Organograma" };

const CSS_IMPRESSAO = `
@media print{
  @page{size:A4 landscape;margin:8mm}
  body *{visibility:hidden}
  .org-impressao,.org-impressao *{visibility:visible}
  .org-impressao{position:absolute;left:0;top:0;width:100%;overflow:visible!important;border:0!important;padding:0!important}
}`;

type Aba = "grafico" | "editar" | "versoes";

export default async function OrganogramaPage({ searchParams }: PageProps<"/rh/organograma">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/rh/organograma"), searchParams]);
  const podeEditar = sessao.papel === "admin" || sessao.papel === "rh";
  const supabase = await createClient();

  const { data: versoesRaw } = await supabase
    .from("rh_organograma_versoes")
    .select("versao, total_nos, total_pessoas, observacao, restaurada_de, criado_em, autor:profiles!rh_organograma_versoes_criado_por_fkey(nome)")
    .order("versao", { ascending: false })
    .limit(300);
  const versoes = versoesRaw ?? [];
  const ultima = versoes[0]?.versao ?? null;
  const pedida = Number(sp.versao);
  const sel = versoes.find((v) => v.versao === pedida) ?? versoes[0] ?? null;
  const abaPedida = typeof sp.aba === "string" ? sp.aba : "";
  const aba: Aba = abaPedida === "versoes" ? "versoes" : abaPedida === "editar" && podeEditar ? "editar" : abaPedida === "grafico" || versoes.length || !podeEditar ? "grafico" : "editar";

  let nos: NoOrg[] = [];
  if (sel && aba !== "versoes") {
    const { data } = await supabase.from("rh_organograma_versoes").select("nos").eq("versao", sel.versao).maybeSingle();
    nos = normalizar(((data?.nos ?? []) as unknown as NoOrg[]) ?? []);
  }

  // funcionários ativos (para o editor e para conferir quem ficou de fora): só admin e RH, que veem o cadastro todo
  let funcionarios: FuncOrg[] = [];
  if (podeEditar && aba !== "versoes") {
    const { data } = await supabase
      .from("employees")
      .select("id, nome, cargo, status, filial:branches!employees_branch_id_fkey(codigo)")
      .neq("status", "desligado")
      .order("nome")
      .limit(5000);
    funcionarios = (data ?? []).map((e) => ({ id: e.id, nome: e.nome, cargo: e.cargo, filial: e.filial?.codigo ?? null }));
  }
  const cob = cobertura(nos);
  const ativos = new Set(funcionarios.map((f) => f.id));
  const foraDoOrg = funcionarios.filter((f) => !cob.naArvore.has(f.id));
  const naoAtivos = podeEditar ? nos.flatMap((n) => n.pessoas.filter((p) => !ativos.has(p.id)).map((p) => ({ ...p, caixa: n.titulo }))) : [];
  const repetidos = [...cob.repetidos].map(([id, caixas]) => ({ nome: nos.flatMap((n) => n.pessoas).find((p) => p.id === id)?.nome ?? "", caixas }));

  const abas: { id: Aba; rotulo: string }[] = [{ id: "grafico", rotulo: "Organograma" }, ...(podeEditar ? [{ id: "editar" as const, rotulo: "Editar" }] : []), { id: "versoes", rotulo: `Versões (${versoes.length})` }];
  const link = (a: Aba, versao?: number | null) => `/rh/organograma?aba=${a}${versao && versao !== ultima ? `&versao=${versao}` : ""}`;

  return (
    <>
      <PageHeader
        eyebrow="RH"
        titulo="Organograma"
        descricao="Quem responde a quem, ligado aos funcionários do RH. Cada vez que salva vira uma versão nova; as antigas ficam no histórico."
        acoes={aba === "grafico" && sel ? <ImprimirOrganograma /> : undefined}
      />
      <style>{CSS_ORGANOGRAMA + CSS_IMPRESSAO}</style>
      <nav aria-label="Abas" className="mb-4 flex flex-wrap gap-2 print:hidden">
        {abas.map((a) => (
          <Link
            key={a.id}
            href={link(a.id, a.id === "versoes" ? null : sel?.versao)}
            aria-current={a.id === aba ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${a.id === aba ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40"}`}
          >
            {a.rotulo}
          </Link>
        ))}
      </nav>

      {aba === "editar" && (
        <EditorOrganograma inicial={nos} base={ultima} restauradaDe={sel && sel.versao !== ultima ? sel.versao : null} funcionarios={funcionarios} />
      )}

      {aba === "grafico" &&
        (!sel ? (
          <Painel>
            <EstadoVazio
              icone={Network}
              titulo="Ainda não há organograma salvo"
              descricao={podeEditar ? "Monte na aba Editar: Enter cria caixa, Tab põe embaixo da de cima, @ põe a pessoa." : "O RH ainda não montou o organograma."}
            />
          </Painel>
        ) : (
          <>
            {podeEditar && (
              <section className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4 print:hidden">
                <Indicador rotulo="Caixas" icone={Network} valor={sel.total_nos} />
                <Indicador rotulo="Funcionários no organograma" icone={Users} valor={`${cob.naArvore.size} de ${funcionarios.length}`} tomValor={foraDoOrg.length ? "atencao" : "sucesso"} detalhe="Ativos, afastados e em férias" />
                <Indicador rotulo="Fora do organograma" valor={foraDoOrg.length} tomValor={foraDoOrg.length ? "atencao" : undefined} detalhe="Ativos que não estão em caixa nenhuma" />
                <Indicador rotulo="Não ativos no cadastro" icone={UserRoundX} valor={naoAtivos.length} tomValor={naoAtivos.length ? "perigo" : undefined} detalhe="Desligados ainda numa caixa" />
              </section>
            )}
            <Painel
              titulo={`Versão ${sel.versao}${sel.versao === ultima ? " (atual)" : ""}`}
              descricao={`Salva em ${formatarDataHora(sel.criado_em)}${sel.autor?.nome ? ` por ${sel.autor.nome}` : ""}${sel.observacao ? ` · ${sel.observacao}` : ""}`}
              acao={
                sel.versao !== ultima ? (
                  <Link href={link("grafico", ultima)} className="text-sm underline">
                    Ver a atual
                  </Link>
                ) : undefined
              }
            >
              <div className="org-impressao overflow-auto border-t bg-white p-4">
                <GraficoOrganograma nos={nos} alertas={podeEditar ? new Set(naoAtivos.map((p) => p.id)) : undefined} />
              </div>
            </Painel>
            {podeEditar && (foraDoOrg.length > 0 || naoAtivos.length > 0 || repetidos.length > 0) && (
              <Painel className="mt-4 print:hidden" titulo="Para validar" descricao="O que o RH precisa conferir antes de dar o organograma por validado.">
                <div className="space-y-4 border-t px-5 py-4 text-sm">
                  {naoAtivos.length > 0 && (
                    <div>
                      <p className="mb-1 font-medium text-red-800">Não estão ativos no cadastro, mas continuam numa caixa ({naoAtivos.length})</p>
                      <ul className="flex flex-wrap gap-1.5">
                        {naoAtivos.map((p) => (
                          <li key={`${p.id}-${p.caixa}`}>
                            <Status tom="perigo">
                              {p.nome} · {p.caixa}
                            </Status>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {repetidos.length > 0 && (
                    <div>
                      <p className="mb-1 font-medium text-amber-800">Em mais de uma caixa ({repetidos.length})</p>
                      <ul className="flex flex-wrap gap-1.5">
                        {repetidos.map((r) => (
                          <li key={r.nome + r.caixas.join()}>
                            <Status tom="atencao">
                              {r.nome}: {r.caixas.join(", ")}
                            </Status>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {foraDoOrg.length > 0 && (
                    <div>
                      <p className="mb-1 font-medium">Ativos fora do organograma ({foraDoOrg.length})</p>
                      <ul className="flex flex-wrap gap-1.5">
                        {foraDoOrg.slice(0, 150).map((f) => (
                          <li key={f.id}>
                            <Status tom="neutro">
                              {f.nome}
                              {f.filial ? ` · ${f.filial}` : ""}
                            </Status>
                          </li>
                        ))}
                        {foraDoOrg.length > 150 && <li className="text-xs text-muted-foreground">e mais {foraDoOrg.length - 150}</li>}
                      </ul>
                      <p className="mt-2 text-xs text-muted-foreground">Equipe de loja pode entrar numa caixa só por loja (ex.: &quot;Equipe F003&quot;) com as pessoas dentro.</p>
                    </div>
                  )}
                </div>
              </Painel>
            )}
          </>
        ))}

      {aba === "versoes" && (
        <Painel titulo="Histórico de versões" icone={History} descricao="Nenhuma versão é apagada. Abrir uma antiga no editor e salvar faz dela a versão atual.">
          {versoes.length === 0 ? (
            <EstadoVazio icone={History} titulo="Nenhuma versão salva" compacto />
          ) : (
            <div className="border-t">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Versão</TableHead>
                    <TableHead>Salva em</TableHead>
                    <TableHead className="hidden md:table-cell">Por</TableHead>
                    <TableHead className="text-right">Caixas</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Pessoas</TableHead>
                    <TableHead className="hidden lg:table-cell">O que mudou</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {versoes.map((v) => (
                    <TableRow key={v.versao}>
                      <TableCell className="font-medium">
                        {v.versao} {v.versao === ultima && <Status tom="sucesso">Atual</Status>}
                      </TableCell>
                      <TableCell className="tabular-nums">{formatarDataHora(v.criado_em)}</TableCell>
                      <TableCell className="hidden md:table-cell">{v.autor?.nome ?? "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{v.total_nos}</TableCell>
                      <TableCell className="hidden text-right tabular-nums sm:table-cell">{v.total_pessoas}</TableCell>
                      <TableCell className="hidden max-w-80 truncate lg:table-cell">
                        {v.observacao ?? ""}
                        {v.restaurada_de ? <span className="text-xs text-muted-foreground"> (a partir da versão {v.restaurada_de})</span> : null}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Link href={link("grafico", v.versao)} className="text-sm underline">
                          Ver
                        </Link>
                        {podeEditar && (
                          <Link href={link("editar", v.versao)} className="ml-3 text-sm underline">
                            {v.versao === ultima ? "Editar" : "Abrir no editor"}
                          </Link>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Painel>
      )}
    </>
  );
}
