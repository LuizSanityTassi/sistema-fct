import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight, CircleCheck, Pencil } from "lucide-react";
import { AvisoSucesso } from "@/components/form/campo";
import { AvisoFalhas } from "@/components/layout/aviso";
import { BadgeAtivo, BadgeStatusFuncionario } from "@/components/layout/badge-status";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { Indisponivel } from "@/components/layout/indisponivel";
import { Aviso } from "@/components/layout/aviso";
import { Status } from "@/components/layout/status";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { linkPendencias } from "@/lib/conciliacao/pendencias-link";
import { exigirAcesso } from "@/lib/auth/session";
import { COR_SITUACAO, ROTULO_CURTO, situacaoDoCaixa, textoDiferenca } from "@/lib/caixa/rotulos";
import { CATEGORIA_CHAMADO_LABEL, PRIORIDADE_LABEL, STATUS_CHAMADO_LABEL } from "@/lib/chamados/rotulos";
import { acompanhaFilial, carregarFicha360Filial, type ParteFicha } from "@/lib/data/ficha-filial";
import { podeVerGastos } from "@/lib/chamados/gastos";
import { mensagemDoErro } from "@/lib/data/consulta";
import { listarDocumentosDaFilial } from "@/lib/data/filial-documentos";
import { obterFilial } from "@/lib/data/filiais";
import { diasAte, ROTULO_DOCUMENTO, ROTULO_SITUACAO, situacaoDocumento, TIPOS_DOCUMENTO, TOM_SITUACAO } from "@/lib/filiais/documentos";
import { itensDeAtencao } from "@/lib/filiais/atencao";
import { podeAcessar } from "@/lib/nav";
import { SITUACAO_ASO } from "@/lib/rh/aso";
import { rotuloCompetencia } from "@/lib/rh/competencia";
import { STATUS_ATIVO_LABEL, TIPO_ATIVO_LABEL } from "@/lib/ti/rotulos";
import { formatarData, formatarMoeda, pluralizar } from "@/lib/formatos";
import { PONTO, TEXTO, type Tom } from "@/lib/tons";
import { alterarStatusFilial } from "../actions";
import { AbaAuditorias } from "./_abas/auditorias";
import { AbaHistorico } from "./_abas/historico";
import { AbaManutencao } from "./_abas/manutencao";
import { AbaPonto } from "./_abas/ponto";
import { AbaVendas } from "./_abas/vendas";
import { Abas } from "@/components/layout/abas";

export async function generateMetadata({ params }: PageProps<"/filiais/[id]">): Promise<Metadata> {
  const { id } = await params;
  const filial = await obterFilial(id);
  return { title: filial ? `${filial.codigo} · ${filial.nome}` : "Unidade" };
}

function Dado({ rotulo, valor, mono }: { rotulo: string; valor?: string | null; mono?: boolean }) {
  return (
    <div>
      <dt className="sobrescrito">{rotulo}</dt>
      <dd className={`mt-0.5 text-sm ${mono ? "font-mono" : ""}`}>{valor || "—"}</dd>
    </div>
  );
}

const ABAS = ["geral", "documentos", "pessoas", "ponto", "vendas", "financeiro", "caixa", "folha", "ti", "manutencao", "auditorias", "historico"] as const;
type Aba = (typeof ABAS)[number];
/** Abas que a leitura principal alimenta; as outras leem o que é delas quando abrem. */
const PARTES: readonly string[] = ["geral", "pessoas", "financeiro", "caixa", "folha", "ti"] satisfies ParteFicha[];

/** Variação contra o mês anterior. Quando o resultado troca de sinal, a porcentagem não diz nada: avisa a virada. */
const variacao = (atual: number, anterior: number | undefined) => {
  if (anterior === undefined || anterior === 0) return null;
  if (anterior < 0 && atual >= 0) return "virou positivo";
  if (anterior > 0 && atual < 0) return "virou negativo";
  const p = ((atual - anterior) / Math.abs(anterior)) * 100;
  return `${p >= 0 ? "↑" : "↓"} ${Math.abs(p).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
};
const fmtValor = (v: number, unidade: string) => (unidade === "horas" ? `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} h` : formatarMoeda(v));

export default async function FilialPage({ params, searchParams }: PageProps<"/filiais/[id]">) {
  const [sessao, { id }, sp] = await Promise.all([exigirAcesso("/filiais"), params, searchParams]);
  const filial = await obterFilial(id);
  if (!filial) notFound();
  // não deu para conferir: segue como quem acompanha, com o aviso de que falta uma consulta (a RLS continua valendo)
  const acompanha = await acompanhaFilial(sessao, filial).catch((e: unknown) => {
    console.error("[filial 360] filiais da pessoa:", mensagemDoErro(e));
    return null;
  });
  const pedida: Aba = ABAS.find((a) => a === sp.aba) ?? "geral";
  const [d, documentos] = await Promise.all([
    carregarFicha360Filial(id, sessao, acompanha !== false && PARTES.includes(pedida) ? (pedida as ParteFicha) : null),
    pedida === "geral" || pedida === "documentos" ? listarDocumentosDaFilial(id) : [],
  ]);
  const admin = sessao.papel === "admin";

  const abre = (rota: string) => podeAcessar(sessao.papel, rota, sessao.telasExtras, sessao.bloqueios);
  const verTrilha = abre("/configuracoes/auditoria");
  const abas = (
    [
      { chave: "geral", rotulo: "Visão geral", ve: true },
      { chave: "documentos", rotulo: "Alvarás", ve: true },
      { chave: "pessoas", rotulo: "Pessoas", ve: d.ve.pessoas },
      { chave: "ponto", rotulo: "Ponto", ve: d.ve.ponto },
      { chave: "vendas", rotulo: "Vendas", ve: d.ve.vendas },
      { chave: "financeiro", rotulo: "Financeiro", ve: d.ve.financeiro },
      { chave: "caixa", rotulo: "Caixa", ve: d.ve.caixa },
      { chave: "folha", rotulo: "Folha", ve: d.ve.folha },
      { chave: "ti", rotulo: "TI e chamados", ve: true },
      { chave: "manutencao", rotulo: "Manutenção", ve: d.ve.chamados },
      { chave: "auditorias", rotulo: "Auditorias", ve: d.ve.auditorias || d.ve.coordenacao },
      { chave: "historico", rotulo: "Histórico", ve: d.ve.chamados || verTrilha },
    ] satisfies { chave: Aba; rotulo: string; ve: boolean }[]
  ).filter((a) => a.ve && (acompanha !== false || a.chave === "geral" || a.chave === "documentos"));
  // aba de um módulo que a pessoa não abre: volta para a visão geral (redirecionando, porque a leitura foi a da aba pedida)
  if (!abas.some((a) => a.chave === pedida)) redirect(`/filiais/${filial.id}`);
  const aba = pedida;
  const linkAba = (a: Aba) => `/filiais/${filial.id}?aba=${a}`;

  const grupo = filial.organizations?.nome_fantasia ?? filial.organizations?.razao_social ?? "";
  const responsavel = filial.responsavel?.nome ?? filial.responsavel_nome ?? null;
  const [ultimo, anterior] = d.financeiro?.meses ?? [];
  const raiz = (filial.cnpj ?? "").replace(/\D/g, "").slice(0, 8);
  const filialTrier = /^F(\d+)$/i.test(filial.codigo) ? Number(filial.codigo.slice(1)) : null;
  const docs = TIPOS_DOCUMENTO.map((tipo) => {
    const doc = documentos.find((x) => x.tipo === tipo) ?? null;
    return { tipo, doc, situacao: situacaoDocumento(doc, d.hoje) };
  });
  const { pessoas, caixa, conciliacao, folha, ativos, chamados, gestao } = d;
  const falhas = acompanha === null ? [...d.falhas, "filiais que você acompanha"] : d.falhas;
  const comSituacao = (...s: string[]) => docs.filter((x) => s.includes(x.situacao)).length;
  const atencao =
    aba === "geral"
      ? itensDeAtencao({
          filialId: filial.id,
          hoje: d.hoje,
          filialTrier,
          documentos: { vencidos: comSituacao("vencido"), semDocumento: comSituacao("sem_documento", "desatualizado"), vencendo: comSituacao("vencendo") },
          aso: pessoas?.aso ?? null,
          quebrasAbertas: caixa?.abertas ?? null,
          ddaAVencer: conciliacao?.aVencer ?? null,
          chamados,
          garantias: ativos?.map((a) => a.garantia_ate) ?? null,
          ajustesPonto: d.ajustesPonto,
          checklistsAguardando: d.visitas,
        })
      : [];
  // consulta que falhou aparece como "—" (o aviso no topo diz qual foi), nunca como zero
  const numeros: { rotulo: string; valor: string; nota?: string; href: string; tom?: Tom }[] = [
    ...(d.ve.pessoas
      ? [{ rotulo: "Funcionários", valor: pessoas ? String(pessoas.porStatus.ativo + pessoas.porStatus.afastado + pessoas.porStatus.ferias) : "—", nota: pessoas?.porStatus.afastado ? `${pluralizar(pessoas.porStatus.afastado, "afastado", "afastados")}` : undefined, href: linkAba("pessoas") }]
      : []),
    ...(d.ve.financeiro && (ultimo || !d.financeiro)
      ? [
          {
            rotulo: ultimo ? `Resultado de ${rotuloCompetencia(ultimo.competencia)}` : "Resultado",
            valor: ultimo ? formatarMoeda(ultimo.resultado) : "—",
            nota: ultimo && variacao(ultimo.resultado, anterior?.resultado) ? `${variacao(ultimo.resultado, anterior?.resultado)} contra o mês anterior` : undefined,
            href: linkAba("financeiro"),
            tom: ultimo && ultimo.resultado < 0 ? ("perigo" as const) : undefined,
          },
        ]
      : []),
    ...(d.ve.caixa ? [{ rotulo: "Quebras em 30 dias", valor: caixa ? String(caixa.quebras) : "—", nota: caixa ? `${caixa.abertas} em aberto` : undefined, href: linkAba("caixa") }] : []),
    ...(d.ve.conciliacao
      ? [{ rotulo: "Pendências do DDA", valor: conciliacao ? String(conciliacao.abertas) : "—", nota: conciliacao?.abertas ? formatarMoeda(conciliacao.valor) : undefined, href: d.ve.financeiro ? linkAba("financeiro") : linkPendencias({ filial: filialTrier ?? undefined }) }]
      : []),
    { rotulo: "Equipamentos", valor: ativos ? String(ativos.length) : "—", href: linkAba("ti") },
    ...(d.ve.chamados ? [{ rotulo: "Chamados abertos", valor: chamados ? String(chamados.length) : "—", href: linkAba("ti") }] : []),
  ];

  return (
    <>
      <PageHeader
        eyebrow={[grupo, filial.regional].filter(Boolean).join(" · ")}
        titulo={`${filial.codigo} — ${filial.nome}`}
        descricao={[filial.razao_social, filial.cnpj].filter(Boolean).join(" · ") || undefined}
        acoes={
          admin ? (
            <>
              <Button variant="outline" nativeButton={false} render={<Link href={`/filiais/${filial.id}/editar`} />}>
                <Pencil data-icon="inline-start" />
                Editar
              </Button>
              <ConfirmarAcao
                titulo={filial.ativo ? "Inativar unidade?" : "Reativar unidade?"}
                descricao={
                  filial.ativo
                    ? `${filial.codigo} — ${filial.nome} deixa de aparecer nas listas e seleções. Nada é apagado: funcionários e histórico continuam vinculados.`
                    : `${filial.codigo} — ${filial.nome} volta a aparecer nas listas e seleções.`
                }
                rotuloBotao={filial.ativo ? "Inativar" : "Reativar"}
                variant={filial.ativo ? "destructive" : "outline"}
                action={alterarStatusFilial}
                campos={{ id: filial.id, ativo: String(!filial.ativo) }}
              />
            </>
          ) : undefined
        }
      />

      {(sp.salvo === "1" || sp.salvo === "documento") && (
        <div className="mb-6">
          <AvisoSucesso mensagem={sp.salvo === "documento" ? "Documento salvo." : "Unidade salva com sucesso."} />
        </div>
      )}

      <AvisoFalhas falhas={falhas} className="mb-4" />
      {acompanha === false && (
        <Aviso tom="info" className="mb-4">
          Esta filial não é uma das que você acompanha. Aqui aparecem só o cadastro e os alvarás.
        </Aviso>
      )}

      <Abas rotulo="Seções da unidade" itens={abas.map((a) => ({ href: linkAba(a.chave), rotulo: a.rotulo, ativa: aba === a.chave }))} />

      {aba === "geral" && (
        <>
          {acompanha !== false && (
            <>
              <section aria-label="Números da unidade" className="mb-4 overflow-hidden rounded-xl border bg-card">
                <ul className="-mb-px -ml-px grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
                  {numeros.map((n) => (
                    <li key={n.rotulo} className="border-b border-l">
                      <Link href={n.href} className="block h-full px-4 py-3 transition-colors hover:bg-muted/50">
                        <span className="block text-xs text-muted-foreground">{n.rotulo}</span>
                        <span className={`mt-0.5 block text-lg font-semibold tabular-nums ${n.tom ? TEXTO[n.tom] : ""}`}>{n.valor}</span>
                        {n.nota && <span className="block text-xs text-muted-foreground">{n.nota}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>

              <section aria-labelledby="atencao-titulo" className="mb-4 rounded-xl border bg-card">
                <h2 id="atencao-titulo" className="px-5 pt-4 pb-3 text-sm font-semibold">
                  Precisa de atenção
                </h2>
                {atencao.length > 0 ? (
                  <ul className="divide-y border-t">
                    {atencao.map((i) => (
                      <li key={i.chave}>
                        <Link href={i.href} className="group flex items-center gap-3 px-5 py-2.5 text-sm transition-colors hover:bg-muted/50">
                          <span aria-hidden className={`size-2 shrink-0 rounded-full ${PONTO[i.tom]}`} />
                          <span className="flex-1">{i.texto}</span>
                          <ArrowRight aria-hidden className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="flex items-center gap-2 border-t px-5 py-4 text-sm text-muted-foreground">
                    {falhas.length ? (
                      "Nada no que deu para consultar agora. Faltou conferir o que está no aviso do topo."
                    ) : (
                      <>
                        <CircleCheck aria-hidden className="size-4 text-emerald-700" />
                        Nada pendente no que você acompanha desta unidade.
                      </>
                    )}
                  </p>
                )}
              </section>
            </>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            <section className="rounded-xl border bg-card p-5 lg:col-span-2">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Dados da unidade</h2>
                <BadgeAtivo ativo={filial.ativo} />
              </div>
              <dl className="grid gap-4 sm:grid-cols-2">
                <Dado rotulo="Grupo" valor={grupo} />
                <Dado rotulo="Regional" valor={filial.regional} />
                <Dado rotulo="Razão social" valor={filial.razao_social} />
                <Dado rotulo="CNPJ" valor={filial.cnpj} mono />
                <Dado rotulo="Cidade / UF" valor={[filial.cidade, filial.estado].filter(Boolean).join(" / ")} />
                <Dado rotulo="Endereço" valor={filial.endereco} />
                <Dado rotulo="Telefone" valor={filial.telefone} />
                <Dado rotulo="E-mail" valor={filial.email} />
                {filialTrier !== null && <Dado rotulo="Loja no Trier" valor={String(filialTrier)} mono />}
                {folha && <Dado rotulo="Código na Domínio" valor={folha.codigoDominio ? String(folha.codigoDominio) : "não informado"} mono />}
              </dl>
            </section>

            <section className="rounded-xl border bg-card p-5">
              <h2 className="mb-4 text-sm font-semibold">Gestão</h2>
              <dl className="grid gap-4">
                <div>
                  <dt className="sobrescrito">Responsável</dt>
                  <dd className="mt-0.5 text-sm">
                    {responsavel ?? "—"}
                    {responsavel && <span className="block text-xs text-muted-foreground">{filial.responsavel ? (filial.responsavel.cargo ?? "Funcionário cadastrado") : "Não vinculado a um funcionário da folha"}</span>}
                  </dd>
                </div>
                {d.leGestao && <Dado rotulo="Gerentes e líderes com acesso" valor={!gestao ? null : gestao.gerentes.length ? gestao.gerentes.join(", ") : "nenhum usuário gerente ou líder nesta loja"} />}
                {d.ve.caixaTudo && d.ve.caixa && (
                  <div>
                    <dt className="sobrescrito">Gestor das quebras de caixa</dt>
                    <dd className="mt-0.5 text-sm">
                      {!gestao ? "—" : (gestao.gestorNome ?? <span className="text-amber-800">não definido</span>)}{" "}
                      <Link href="/financeiro/diferenca-caixa/gestores" className="text-xs text-fct-tinta underline">
                        trocar
                      </Link>
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          </div>
        </>
      )}

      {aba === "documentos" && (
        <section className="rounded-xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
            <h2 className="text-sm font-semibold">Alvarás e licenças</h2>
            <Link href="/filiais/alvaras" className="text-xs text-fct-tinta underline">
              Ver todas as filiais
            </Link>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Documento</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead className="hidden sm:table-cell">Número</TableHead>
                <TableHead>Emissão</TableHead>
                <TableHead>Vencimento</TableHead>
                <TableHead className="hidden md:table-cell">Observação</TableHead>
                {admin && <TableHead className="w-16" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {docs.map(({ tipo, doc, situacao }) => {
                const dias = doc?.vencimento ? diasAte(doc.vencimento, d.hoje) : null;
                return (
                  <TableRow key={tipo}>
                    <TableCell className="font-medium">
                      {ROTULO_DOCUMENTO[tipo]}
                      {doc?.anexo_path && (
                        <a href={`/api/arquivos/alvara/${doc.id}`} className="block text-xs font-normal text-fct-tinta underline">
                          ver arquivo
                        </a>
                      )}
                    </TableCell>
                    <TableCell>
                      <Status tom={TOM_SITUACAO[situacao]}>{ROTULO_SITUACAO[situacao]}</Status>
                    </TableCell>
                    <TableCell className="hidden font-mono text-xs sm:table-cell">{doc?.numero ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatarData(doc?.emissao)}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatarData(doc?.vencimento)}
                      {dias !== null && (
                        <span className={`block text-xs ${dias < 0 ? "text-red-700" : dias <= 60 ? "text-amber-800" : "text-muted-foreground"}`}>
                          {dias < 0 ? `venceu há ${-dias} dia(s)` : dias === 0 ? "vence hoje" : `faltam ${dias} dia(s)`}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="hidden max-w-64 text-xs text-muted-foreground md:table-cell">{doc?.observacao ?? "—"}</TableCell>
                    {admin && (
                      <TableCell>
                        <Link href={`/filiais/${filial.id}/documentos/${tipo}`} className="text-xs font-medium text-fct-tinta underline">
                          {doc ? "Editar" : "Cadastrar"}
                        </Link>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {documentos.length > 0 && (
            <p className="border-t px-5 py-3 text-xs text-muted-foreground">
              Vencido e vencendo (60 dias) saem da data de vencimento. Sem data, o documento fica com a situação informada no controle.
            </p>
          )}
        </section>
      )}

      {aba === "pessoas" && d.ve.pessoas && !pessoas && <Indisponivel oque="os funcionários" className="rounded-xl border bg-card" />}
      {aba === "pessoas" && pessoas && (
        <section className="rounded-xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
            <h2 className="text-sm font-semibold">
              Funcionários ({pluralizar(pessoas.lista.length, "pessoa", "pessoas")}) · {pessoas.porStatus.ativo} ativos{pessoas.porStatus.afastado ? ` · ${pessoas.porStatus.afastado} afastados` : ""}
              {pessoas.porStatus.ferias ? ` · ${pessoas.porStatus.ferias} em férias` : ""}
            </h2>
            <span className="text-xs text-muted-foreground">
              ASO: {pessoas.aso.vencido} vencido(s) · {pessoas.aso.vencendo} vencendo · {pessoas.aso.sem_aso} sem ASO{pessoas.aso.sem_validade ? ` · ${pessoas.aso.sem_validade} sem validade informada` : ""}
            </span>
          </div>
          {pessoas.lista.length === 0 ? (
            <p className="border-t px-5 py-6 text-sm text-muted-foreground">Nenhum funcionário cadastrado nesta unidade.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-24">Matrícula</TableHead>
                  <TableHead>Nome</TableHead>
                  <TableHead className="hidden md:table-cell">Cargo</TableHead>
                  <TableHead className="hidden sm:table-cell">Admissão</TableHead>
                  <TableHead className="hidden sm:table-cell">ASO</TableHead>
                  <TableHead className="w-28">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pessoas.lista.map((f) => {
                  const s = f.status === "desligado" ? null : pessoas.situacaoAso(f.id);
                  return (
                    <TableRow key={f.id}>
                      <TableCell className="font-mono text-xs">{f.matricula ?? "—"}</TableCell>
                      <TableCell className="font-medium">
                        <Link href={`/rh/funcionarios/${f.id}`} className="hover:underline">
                          {f.nome}
                        </Link>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">{f.cargo ?? "—"}</TableCell>
                      <TableCell className="hidden sm:table-cell">{formatarData(f.data_admissao)}</TableCell>
                      <TableCell className={`hidden text-xs sm:table-cell ${s ? TEXTO[SITUACAO_ASO[s].tom] : "text-muted-foreground"}`}>
                        {s ? SITUACAO_ASO[s].rotulo : "—"}
                      </TableCell>
                      <TableCell>
                        <BadgeStatusFuncionario status={f.status} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </section>
      )}

      {aba === "financeiro" && d.ve.financeiro && (
        <div className="grid gap-4 lg:grid-cols-3">
          <section className="rounded-xl border bg-card lg:col-span-2">
            <div className="flex items-center justify-between px-5 pt-4">
              <h2 className="text-sm font-semibold">Receitas × despesas (realizado)</h2>
              {abre("/financeiro/lancamentos") && (
                <Link href={`/financeiro/lancamentos?filial=${filial.id}`} className="text-xs text-fct-tinta underline">
                  Ver lançamentos
                </Link>
              )}
            </div>
            {!d.financeiro ? (
              <Indisponivel oque="os lançamentos do financeiro" />
            ) : d.financeiro.meses.length === 0 ? (
              <p className="px-5 py-8 text-sm text-muted-foreground">Nenhum lançamento financeiro desta unidade.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mês</TableHead>
                    <TableHead className="text-right">Receitas</TableHead>
                    <TableHead className="text-right">Despesas</TableHead>
                    <TableHead className="text-right">Resultado</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">vs mês anterior</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.financeiro.meses.map((m, i, meses) => (
                    <TableRow key={m.competencia}>
                      <TableCell>{rotuloCompetencia(m.competencia)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatarMoeda(m.receitas)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatarMoeda(m.despesas)}</TableCell>
                      <TableCell className={`text-right font-medium tabular-nums ${m.resultado < 0 ? "text-red-700" : "text-emerald-700"}`}>{formatarMoeda(m.resultado)}</TableCell>
                      <TableCell className="hidden text-right text-xs text-muted-foreground sm:table-cell">{variacao(m.resultado, meses[i + 1]?.resultado) ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>

          <div className="space-y-4">
            {ultimo && d.financeiro && d.financeiro.topDespesas.length > 0 && (
              <section className="rounded-xl border bg-card p-5">
                <h2 className="mb-2 text-sm font-semibold">Maiores despesas · {rotuloCompetencia(ultimo.competencia)}</h2>
                <ul className="space-y-1.5 text-sm">
                  {d.financeiro.topDespesas.map(([nome, v]) => (
                    <li key={nome} className="flex justify-between gap-2">
                      <span className="truncate">{nome}</span>
                      <span className="tabular-nums">{formatarMoeda(v)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {d.ve.conciliacao && (
              <section className="rounded-xl border bg-card p-5">
                <h2 className="mb-1 text-sm font-semibold">Conciliação</h2>
                {!conciliacao ? (
                  <p className="text-sm text-amber-800">Não deu para consultar as pendências agora.</p>
                ) : conciliacao.abertas === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhuma pendência em aberto.</p>
                ) : (
                  <>
                    <p className="mb-2 text-sm">
                      {pluralizar(conciliacao.abertas, "pendência", "pendências")} · {formatarMoeda(conciliacao.valor)}
                    </p>
                    <ul className="divide-y text-xs">
                      {conciliacao.proximas.map((p) => (
                        <li key={p.chave} className="flex justify-between gap-2 py-1.5">
                          <span className="min-w-0 truncate">{p.beneficiario ?? p.problema}</span>
                          <span className="shrink-0 text-muted-foreground tabular-nums">{formatarData(p.vencimento)}</span>
                        </li>
                      ))}
                    </ul>
                    {filialTrier !== null && (
                      <Link href={linkPendencias({ filial: filialTrier, ordem: "vencimento" })} className="mt-2 inline-block text-xs text-fct-tinta underline">
                        Abrir pendências da loja
                      </Link>
                    )}
                  </>
                )}
              </section>
            )}
          </div>
        </div>
      )}

      {aba === "caixa" && d.ve.caixa && !caixa && <Indisponivel oque="as quebras de caixa" className="rounded-xl border bg-card" />}
      {aba === "caixa" && caixa && (
        <>
          <section aria-label="Caixa nos últimos 30 dias" className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ...(caixa.caixas !== null ? [{ r: "Caixas lidos (30 dias)", v: String(caixa.caixas) }] : []),
              { r: "Quebras", v: String(caixa.quebras) },
              { r: "Faltas (descontadas)", v: formatarMoeda(caixa.faltas) },
              { r: "Sobras (descontadas)", v: formatarMoeda(caixa.sobras) },
            ].map((k) => (
              <div key={k.r} className="rounded-xl border bg-card p-4">
                <p className="rotulo">{k.r}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{k.v}</p>
              </div>
            ))}
          </section>
          <section className="rounded-xl border bg-card">
            <div className="flex items-center justify-between px-5 pt-4">
              <h2 className="text-sm font-semibold">Últimas quebras</h2>
              {d.ve.caixaTudo && (
                <Link href={`/financeiro/diferenca-caixa?filial=${filial.id}`} className="text-xs text-fct-tinta underline">
                  Ver na Diferença de caixa
                </Link>
              )}
            </div>
            {caixa.ultimas.length === 0 ? (
              <p className="px-5 py-8 text-sm text-muted-foreground">Nenhuma quebra de caixa nos últimos 30 dias.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Caixa</TableHead>
                    <TableHead>Operador</TableHead>
                    <TableHead className="text-right">Diferença</TableHead>
                    <TableHead>Situação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {caixa.ultimas.map((q) => {
                    const st = situacaoDoCaixa(q.classe, q.andamento);
                    const dif = Number(q.diferenca);
                    return (
                      <TableRow key={q.id}>
                        <TableCell className="whitespace-nowrap">{formatarData(q.dia)}</TableCell>
                        <TableCell className="font-mono text-xs">
                          {d.ve.caixaTudo ? (
                            <Link href={`/financeiro/diferenca-caixa/${q.id}`} className="text-fct-tinta hover:underline">
                              {q.origem === "manual" ? "manual" : q.numero_caixa}
                            </Link>
                          ) : q.origem === "manual" ? (
                            "manual"
                          ) : (
                            q.numero_caixa
                          )}
                        </TableCell>
                        <TableCell>{q.nome_operador}</TableCell>
                        <TableCell className={`text-right font-medium whitespace-nowrap tabular-nums ${dif > 0 ? "text-red-700" : "text-sky-700"}`}>{textoDiferenca(dif)}</TableCell>
                        <TableCell>
                          <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${COR_SITUACAO[st]}`}>{ROTULO_CURTO[st]}</span>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </section>
        </>
      )}

      {aba === "folha" && d.ve.folha && !folha && <Indisponivel oque="os lançamentos da folha" className="rounded-xl border bg-card" />}
      {aba === "folha" && folha && (
        <div className="grid gap-4 md:grid-cols-2">
          {[folha.atual, folha.anterior].map((m) => (
            <section key={m.competencia} className="rounded-xl border bg-card p-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Lançamentos · {rotuloCompetencia(m.competencia)}</h2>
                <Link href={`/rh/lancamentos?${new URLSearchParams({ competencia: m.competencia, ...(raiz ? { empresa: raiz, filial: filial.id } : {}) })}`} className="text-xs text-fct-tinta underline">
                  Abrir na folha
                </Link>
              </div>
              <p className="mb-2 text-xs text-muted-foreground">{m.funcionarios} funcionário(s) com lançamento</p>
              {m.eventos.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum lançamento.</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {m.eventos.map((e) => (
                    <li key={e.nome} className="flex justify-between gap-2">
                      <span>{e.nome}</span>
                      <span className="tabular-nums">{fmtValor(e.total, e.unidade)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {filial.cnpj && (
                <a href={`/api/folha-lancamentos/planilha?competencia=${m.competencia}&filial=${filial.id}`} className="mt-3 inline-block text-xs font-medium text-fct-tinta underline">
                  Baixar a planilha da contabilidade
                </a>
              )}
            </section>
          ))}
        </div>
      )}

      {aba === "vendas" && <AbaVendas filialId={filial.id} rede={abre("/vendas/filiais")} />}
      {aba === "ponto" && <AbaPonto filialId={filial.id} decide={d.ve.decidePonto} />}
      {aba === "manutencao" && <AbaManutencao filialId={filial.id} verGastos={podeVerGastos(sessao)} />}
      {aba === "auditorias" && <AbaAuditorias filialId={filial.id} auditorias={d.ve.auditorias} coordenacao={d.ve.coordenacao} />}
      {aba === "historico" && <AbaHistorico filialId={filial.id} chamados={d.ve.chamados} alteracoes={verTrilha} />}

      {aba === "ti" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border bg-card">
            <div className="flex items-center justify-between px-5 pt-4">
              <h2 className="text-sm font-semibold">Equipamentos{ativos ? ` (${ativos.length})` : ""}</h2>
              {abre("/ti/ativos") && (
                <Link href={`/ti/ativos?filial=${filial.id}`} className="text-xs text-fct-tinta underline">
                  Abrir inventário
                </Link>
              )}
            </div>
            {!ativos ? (
              <Indisponivel oque="os equipamentos" />
            ) : ativos.length === 0 ? (
              <p className="px-5 py-8 text-sm text-muted-foreground">Nenhum equipamento cadastrado nesta loja.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Equipamento</TableHead>
                    <TableHead>Responsável</TableHead>
                    <TableHead>Situação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ativos.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>
                        <span className="font-medium">{TIPO_ATIVO_LABEL[a.tipo] ?? a.tipo}</span>
                        <span className="block text-xs text-muted-foreground">
                          {a.descricao}
                          {a.patrimonio ? ` · ${a.patrimonio}` : ""}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs">{a.responsavel?.nome ?? "—"}</TableCell>
                      <TableCell className="text-xs">{STATUS_ATIVO_LABEL[a.status]}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>
          <section className="rounded-xl border bg-card">
            <div className="flex items-center justify-between px-5 pt-4">
              <h2 className="text-sm font-semibold">Chamados abertos{chamados ? ` (${chamados.length})` : ""}</h2>
              <Link href={`/chamados?filial=${filial.id}`} className="text-xs text-fct-tinta underline">
                Ver chamados
              </Link>
            </div>
            {!chamados ? (
              <Indisponivel oque="os chamados" />
            ) : chamados.length === 0 ? (
              <p className="px-5 py-8 text-sm text-muted-foreground">Nenhum chamado aberto desta loja.</p>
            ) : (
              <ul className="divide-y">
                {chamados.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                    <span className="font-mono text-xs text-muted-foreground">#{c.numero}</span>
                    <Link href={`/chamados/${c.id}`} className="min-w-0 flex-1 truncate hover:underline">
                      {c.titulo}
                    </Link>
                    <span className="hidden text-xs text-muted-foreground sm:inline">{CATEGORIA_CHAMADO_LABEL[c.categoria]}</span>
                    <span className={`text-xs ${c.prioridade === "critica" ? "font-semibold text-red-700" : c.prioridade === "alta" ? "text-orange-700" : "text-muted-foreground"}`}>{PRIORIDADE_LABEL[c.prioridade]}</span>
                    <span className="hidden text-xs text-muted-foreground md:inline">{STATUS_CHAMADO_LABEL[c.status]}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="border-t px-5 py-3">
              <Link href={`/chamados/novo?filial=${filial.id}`} className="text-xs font-medium text-fct-tinta underline">
                Abrir chamado para esta loja
              </Link>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
