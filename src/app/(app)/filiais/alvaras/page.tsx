import Link from "next/link";
import { SelectNativo } from "@/components/form/campo";
import { PageHeader } from "@/components/layout/page-header";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { listarDocumentosDaRede } from "@/lib/data/filial-documentos";
import {
  DATA_PRINCIPAL,
  ehTipoDocumento,
  ROTULO_CURTO_DOCUMENTO,
  ROTULO_DOCUMENTO,
  ROTULO_SITUACAO,
  SITUACOES_PENDENTES,
  situacaoDocumento,
  TIPOS_DOCUMENTO,
  TOM_SITUACAO,
  type SituacaoDocumento,
} from "@/lib/filiais/documentos";
import { formatarData } from "@/lib/formatos";
import { TEXTO } from "@/lib/tons";
import { hojeBrasil } from "@/lib/validacao/datas";

export const metadata = { title: "Alvarás e licenças" };

const FILTROS: { chave: string; rotulo: string; casa: (s: SituacaoDocumento) => boolean }[] = [
  { chave: "pendentes", rotulo: "Com pendência", casa: (s) => SITUACOES_PENDENTES.includes(s) },
  { chave: "vencido", rotulo: "Vencidos", casa: (s) => s === "vencido" },
  { chave: "vencendo", rotulo: "Vencendo (60 dias)", casa: (s) => s === "vencendo" },
  { chave: "sem_documento", rotulo: "Sem documento / desatualizado", casa: (s) => s === "sem_documento" || s === "desatualizado" },
  { chave: "andamento", rotulo: "Em andamento / protocolado", casa: (s) => s === "em_andamento" || s === "protocolado" },
  { chave: "em_dia", rotulo: "Em dia", casa: (s) => s === "em_dia" },
  { chave: "sem_cadastro", rotulo: "Não cadastrados", casa: (s) => s === "sem_cadastro" },
];

export default async function AlvarasPage({ searchParams }: PageProps<"/filiais/alvaras">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/filiais"), searchParams]);
  const admin = sessao.papel === "admin";
  const hoje = hojeBrasil();
  const situacaoFiltro = typeof sp.situacao === "string" ? FILTROS.find((f) => f.chave === sp.situacao) : undefined;
  const tipoFiltro = ehTipoDocumento(sp.tipo) ? sp.tipo : undefined;
  const regional = typeof sp.regional === "string" && sp.regional ? sp.regional : undefined;
  const inativas = sp.inativas === "1";

  const filiais = (await listarDocumentosDaRede(inativas)).map((f) => ({
    ...f,
    docs: Object.fromEntries(
      TIPOS_DOCUMENTO.map((t) => {
        const doc = f.documentos.find((x) => x.tipo === t) ?? null;
        return [t, { doc, situacao: situacaoDocumento(doc, hoje) }];
      }),
    ) as Record<(typeof TIPOS_DOCUMENTO)[number], { doc: (typeof f.documentos)[number] | null; situacao: SituacaoDocumento }>,
  }));
  const regionais = [...new Set(filiais.map((f) => f.regional).filter((r): r is string => !!r))].sort();
  const tiposVistos = tipoFiltro ? [tipoFiltro] : [...TIPOS_DOCUMENTO];

  const daRegional = filiais.filter((f) => !regional || f.regional === regional);
  const contagem = new Map<SituacaoDocumento, number>();
  for (const f of daRegional) for (const t of tiposVistos) contagem.set(f.docs[t].situacao, (contagem.get(f.docs[t].situacao) ?? 0) + 1);
  const linhas = daRegional.filter((f) => !situacaoFiltro || tiposVistos.some((t) => situacaoFiltro.casa(f.docs[t].situacao)));

  const cartoes: { rotulo: string; valor: number; tom: keyof typeof TEXTO; filtro: string }[] = [
    { rotulo: "Vencidos", valor: contagem.get("vencido") ?? 0, tom: "perigo", filtro: "vencido" },
    { rotulo: "Vencendo em 60 dias", valor: contagem.get("vencendo") ?? 0, tom: "atencao", filtro: "vencendo" },
    { rotulo: "Sem documento / desatualizado", valor: (contagem.get("sem_documento") ?? 0) + (contagem.get("desatualizado") ?? 0), tom: "alerta", filtro: "sem_documento" },
    { rotulo: "Em andamento / protocolado", valor: (contagem.get("em_andamento") ?? 0) + (contagem.get("protocolado") ?? 0), tom: "info", filtro: "andamento" },
    { rotulo: "Em dia", valor: contagem.get("em_dia") ?? 0, tom: "sucesso", filtro: "em_dia" },
  ];
  const link = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(tipoFiltro ? { tipo: tipoFiltro } : {}), ...(regional ? { regional } : {}), ...(inativas ? { inativas: "1" } : {}), ...extra });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    return `/filiais/alvaras${p.size ? `?${p}` : ""}`;
  };

  return (
    <>
      <PageHeader
        eyebrow="Filiais"
        titulo="Alvarás e licenças"
        descricao="Alvará Sanitário, Alvará de Funcionamento, CRF, Bombeiros e AFE de cada filial. Vencido e vencendo (60 dias) saem da data de vencimento."
      />

      <section aria-label="Resumo" className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {cartoes.map((c) => (
          <Link key={c.rotulo} href={link({ situacao: c.filtro })} className={`rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 ${situacaoFiltro?.chave === c.filtro && c.filtro ? "border-primary/60" : ""}`}>
            <span className="rotulo">{c.rotulo}</span>
            <span className={`mt-1 block text-lg font-semibold tabular-nums ${c.valor ? TEXTO[c.tom] : "text-muted-foreground"}`}>{c.valor}</span>
          </Link>
        ))}
      </section>

      <form method="get" className="mb-4 grid gap-2 rounded-xl border bg-card p-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[auto_auto_auto_auto_auto] sm:items-center">
        <SelectNativo name="situacao" defaultValue={situacaoFiltro?.chave ?? ""} aria-label="Situação" className="xl:w-56">
          <option value="">Todas as situações</option>
          {FILTROS.map((f) => (
            <option key={f.chave} value={f.chave}>
              {f.rotulo}
            </option>
          ))}
        </SelectNativo>
        <SelectNativo name="tipo" defaultValue={tipoFiltro ?? ""} aria-label="Documento" className="xl:w-52">
          <option value="">Todos os documentos</option>
          {TIPOS_DOCUMENTO.map((t) => (
            <option key={t} value={t}>
              {ROTULO_DOCUMENTO[t]}
            </option>
          ))}
        </SelectNativo>
        <SelectNativo name="regional" defaultValue={regional ?? ""} aria-label="Regional" className="xl:w-44">
          <option value="">Todas as regionais</option>
          {regionais.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </SelectNativo>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <input type="checkbox" name="inativas" value="1" defaultChecked={inativas} /> incluir inativas
        </label>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </form>

      <section className="rounded-xl border bg-card">
        <p className="px-5 py-3 text-xs text-muted-foreground">
          {linhas.length} filial(is). {admin ? "Clique no documento para atualizar." : "Clique no documento para abrir a ficha da filial."}
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-48">Filial</TableHead>
              {tiposVistos.map((t) => (
                <TableHead key={t}>
                  {ROTULO_CURTO_DOCUMENTO[t]}
                  <span className="block text-[10px] font-normal text-muted-foreground">{DATA_PRINCIPAL[t] === "vencimento" ? "vencimento" : "emissão"}</span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((f) => (
              <TableRow key={f.id}>
                <TableCell>
                  <Link href={`/filiais/${f.id}?aba=documentos`} className="font-medium hover:underline">
                    {f.codigo}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {f.nome}
                    {!f.ativo ? " · inativa" : ""}
                  </span>
                </TableCell>
                {tiposVistos.map((t) => {
                  const { doc, situacao } = f.docs[t];
                  const data = doc ? (DATA_PRINCIPAL[t] === "vencimento" ? (doc.vencimento ?? doc.emissao) : (doc.emissao ?? doc.vencimento)) : null;
                  const apagado = situacaoFiltro && !situacaoFiltro.casa(situacao);
                  return (
                    <TableCell key={t} className={apagado ? "opacity-40" : undefined}>
                      <Link href={admin ? `/filiais/${f.id}/documentos/${t}` : `/filiais/${f.id}?aba=documentos`} className="inline-flex flex-col gap-0.5" title={doc?.observacao ?? undefined}>
                        <Status tom={TOM_SITUACAO[situacao]}>{ROTULO_SITUACAO[situacao]}</Status>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {data ? formatarData(data) : doc?.observacao ? doc.observacao.slice(0, 28) : ""}
                        </span>
                      </Link>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
            {linhas.length === 0 && (
              <TableRow>
                <TableCell colSpan={tiposVistos.length + 1} className="py-8 text-center text-sm text-muted-foreground">
                  Nenhuma filial com esse filtro.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </section>
    </>
  );
}
