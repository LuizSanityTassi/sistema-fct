import Link from "next/link";
import { ArrowLeftRight, ChevronLeft, TriangleAlert } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { Aviso } from "@/components/layout/aviso";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { dados } from "@/lib/data/consulta";
import { recursoLigado } from "@/lib/data/recursos";
import { caixasColetados, detalheRetiradas, lerFiltrosRetiradas, paramsRetiradas, resumoRetiradas, type SituacaoConferencia } from "@/lib/data/retiradas";
import { formatarData, formatarDataHora, formatarMoeda } from "@/lib/formatos";
import { createClient } from "@/lib/supabase/server";
import type { Tom } from "@/lib/tons";
import { salvarConferenciaRetirada } from "./actions";
import { ConferenciaRetiradaForm } from "./conferencia-form";
import { TabelaDeclarados, TabelaRetiradas } from "./tabelas";

export const metadata = { title: "Retiradas de caixa" };

const tomDiferenca = (v: number) => (Math.abs(v) < 0.005 ? "text-emerald-700" : "text-red-700");
const SITUACAO: Record<SituacaoConferencia, { tom: Tom; rotulo: string }> = {
  a_conferir: { tom: "atencao", rotulo: "A conferir" },
  comentado: { tom: "info", rotulo: "Comentado" },
  conferido: { tom: "sucesso", rotulo: "Conferido" },
  mudou: { tom: "alerta", rotulo: "Conferido, mas mudou depois" },
};
const query = (p: Record<string, string | undefined>) => new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => !!e[1])).toString();

/** Retiradas de dinheiro dos caixas (Trier) × depósitos declarados pelas lojas (sangrias) — a tela "Pesquisar Retirada de Caixa" da Zanini. */
export default async function RetiradasPage({ searchParams }: PageProps<"/financeiro/retiradas">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/financeiro/retiradas"), searchParams]);
  const f = lerFiltrosRetiradas(sp);
  const params = paramsRetiradas(f);
  const supabase = await createClient();
  const [lojas, contas, coletados, bancoSoDepositos] = await Promise.all([
    dados(supabase.from("branches").select("id, codigo, nome, ativo").order("codigo")),
    dados(supabase.from("fin_contas_bancarias").select("id, apelido").eq("ativa", true).eq("aceita_sangria", true).order("apelido")),
    caixasColetados(),
    recursoLigado("retiradas_banco_so_depositos"),
  ]);
  const porId = new Map(lojas.map((l) => [l.id, l]));
  const filial = f.filial ? porId.get(f.filial) : undefined;
  const podeConferir = sessao.papel === "admin" || sessao.papel === "financeiro";
  const soDepositos = !!f.conta && bancoSoDepositos;
  const faltaColetar = !coletados.ate || coletados.ate < f.retAte || !coletados.de || coletados.de > f.retDe;

  return (
    <>
      <PageHeader
        eyebrow="Financeiro"
        titulo={filial ? `Retiradas de caixa · ${filial.codigo} ${filial.nome}` : "Retiradas de caixa"}
        descricao="Dinheiro retirado dos caixas para depósito (Trier) × o que a loja declarou nas sangrias. A diferença é retirada − declarado."
        acoes={
          filial ? (
            <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/financeiro/retiradas?${query({ ...params, filial: undefined })}`} />}>
              <ChevronLeft data-icon="inline-start" />
              Todas as filiais
            </Button>
          ) : undefined
        }
      />

      <form method="get" className="mb-4 grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_auto_auto_auto_auto_auto]">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Filial</span>
          <SelectNativo name="filial" defaultValue={f.filial ?? ""}>
            <option value="">Todas</option>
            {lojas
              .filter((l) => l.ativo || l.id === f.filial)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.codigo} — {l.nome}
                </option>
              ))}
          </SelectNativo>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Banco do depósito</span>
          <SelectNativo name="conta" defaultValue={f.conta ?? ""}>
            <option value="">Todos</option>
            {contas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.apelido}
              </option>
            ))}
          </SelectNativo>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Retirada de</span>
          <Input type="date" name="ret_de" defaultValue={f.retDe} />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">até</span>
          <Input type="date" name="ret_ate" defaultValue={f.retAte} />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Depósito de</span>
          <Input type="date" name="dep_de" defaultValue={f.depDe} />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">até</span>
          <Input type="date" name="dep_ate" defaultValue={f.depAte} />
        </label>
        <div className="flex items-end">
          <Button type="submit" variant="outline" className="w-full">
            Pesquisar
          </Button>
        </div>
      </form>

      {faltaColetar && (
        <p className="mb-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            As retiradas do Trier foram buscadas de {coletados.de ? formatarData(coletados.de) : "—"} a {coletados.ate ? formatarData(coletados.ate) : "—"}: fora disso ainda não aparecem e a diferença sai errada. O robô busca sozinho toda manhã.
          </span>
        </p>
      )}

      {f.conta && (
        <Aviso tom="atencao" className="mb-4" titulo={soDepositos ? "Com um banco escolhido aparecem só os depósitos" : "Com um banco escolhido, a diferença não quer dizer dinheiro faltando"}>
          O Trier não diz para qual banco foi cada retirada{soDepositos ? "." : ": entram todas, contra os depósitos só deste banco."} Para {soDepositos ? "ver a diferença e conferir" : "conferir"} a loja, escolha “Todos” em Banco do depósito.
        </Aviso>
      )}

      {filial && f.filial ? (
        <DetalheFilial filtros={f} params={params} podeConferir={podeConferir} soDepositos={soDepositos} />
      ) : (
        <ResumoFiliais filtros={f} params={params} porId={porId} soDepositos={soDepositos} />
      )}
    </>
  );
}

async function ResumoFiliais({
  filtros,
  params,
  porId,
  soDepositos,
}: {
  filtros: ReturnType<typeof lerFiltrosRetiradas>;
  params: Record<string, string | undefined>;
  porId: Map<string, { codigo: string; nome: string }>;
  soDepositos: boolean;
}) {
  const r = await resumoRetiradas(filtros);
  const linhas = r.linhas
    .filter((l) => !soDepositos || l.depositos > 0)
    .map((l) => ({ ...l, loja: porId.get(l.branchId) }))
    .sort((a, b) => Math.abs(b.diferenca) - Math.abs(a.diferenca) || (a.loja?.codigo ?? "").localeCompare(b.loja?.codigo ?? ""));
  const comDiferenca = linhas.filter((l) => Math.abs(l.diferenca) >= 0.005).length;

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {!soDepositos && <Cartao rotulo="Total de retirada" valor={formatarMoeda(r.totalRetirada)} nota={`${formatarData(filtros.retDe)} a ${formatarData(filtros.retAte)}`} />}
        <Cartao rotulo="Total declarado" valor={formatarMoeda(r.totalDeclarado)} nota={`depósitos de ${formatarData(filtros.depDe)} a ${formatarData(filtros.depAte)}`} />
        {!soDepositos && <Cartao rotulo="Diferença" valor={formatarMoeda(r.diferenca)} tom={tomDiferenca(r.diferenca)} nota="retirada − declarado" />}
        {!soDepositos && <Cartao rotulo="Filiais com diferença" valor={String(comDiferenca)} nota={`de ${linhas.length} na lista`} />}
      </div>
      <section className="rounded-xl border bg-card">
        {linhas.length === 0 ? (
          <EstadoVazio icone={ArrowLeftRight} titulo="Nenhuma retirada nem depósito nesse período" descricao="Mude as datas. As retiradas do Trier entram sozinhas toda manhã." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Filial</TableHead>
                {!soDepositos && <TableHead className="text-right">Retirada</TableHead>}
                <TableHead className="text-right">Declarado</TableHead>
                {!soDepositos && <TableHead className="text-right">Diferença</TableHead>}
                {!soDepositos && <TableHead>Conferência</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {linhas.map((l) => (
                <TableRow key={l.branchId}>
                  <TableCell>
                    <Link href={`/financeiro/retiradas?${query({ ...params, filial: l.branchId })}`} className="font-medium hover:underline">
                      <span className="font-mono text-xs">{l.loja?.codigo ?? "?"}</span> {l.loja?.nome}
                    </Link>
                  </TableCell>
                  {!soDepositos && (
                    <TableCell className="text-right tabular-nums">
                      {formatarMoeda(l.retirada)}
                      <span className="block text-[11px] text-muted-foreground">{l.retiradas === 1 ? "1 retirada" : `${l.retiradas} retiradas`}</span>
                    </TableCell>
                  )}
                  <TableCell className="text-right tabular-nums">
                    {formatarMoeda(l.declarado)}
                    <span className="block text-[11px] text-muted-foreground">{l.depositos === 1 ? "1 depósito" : `${l.depositos} depósitos`}</span>
                  </TableCell>
                  {!soDepositos && <TableCell className={`text-right font-medium tabular-nums ${tomDiferenca(l.diferenca)}`}>{formatarMoeda(l.diferenca)}</TableCell>}
                  {!soDepositos && (
                    <TableCell>
                      <Status tom={SITUACAO[l.situacao].tom}>{SITUACAO[l.situacao].rotulo}</Status>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </>
  );
}

async function DetalheFilial({
  filtros,
  params,
  podeConferir,
  soDepositos,
}: {
  filtros: ReturnType<typeof lerFiltrosRetiradas> & { filial?: string };
  params: Record<string, string | undefined>;
  podeConferir: boolean;
  soDepositos: boolean;
}) {
  const d = await detalheRetiradas(filtros, filtros.filial!);
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {!soDepositos && (
          <Painel id="retiradas" titulo="Retiradas dos caixas" descricao={`Trier · retiradas de caixa para depósito de ${formatarData(filtros.retDe)} a ${formatarData(filtros.retAte)}`}>
            <TabelaRetiradas retiradas={d.retiradas} total={d.totalRetirada} />
          </Painel>
        )}
        <Painel id="declarado" titulo="Depósitos declarados (sangrias)" descricao={`Depósito de ${formatarData(filtros.depDe)} a ${formatarData(filtros.depAte)}, sem as canceladas`}>
          <TabelaDeclarados declarados={d.declarados} total={d.totalDeclarado} />
        </Painel>
      </div>

      {!soDepositos && (
        <Painel id="conferencia" titulo="Conferência" descricao="Retirada − declarado no período pesquisado" acao={<Status tom={SITUACAO[d.situacao].tom}>{SITUACAO[d.situacao].rotulo}</Status>}>
          <div className="grid gap-4 px-5 pb-5">
            <div className="grid grid-cols-3 gap-3">
              <Cartao rotulo="Total de retirada" valor={formatarMoeda(d.totalRetirada)} />
              <Cartao rotulo="Total declarado" valor={formatarMoeda(d.totalDeclarado)} />
              <Cartao rotulo="Diferença" valor={formatarMoeda(d.diferenca)} tom={tomDiferenca(d.diferenca)} />
            </div>
            {d.situacao === "mudou" && d.ultima && (
              <Aviso tom="atencao" titulo="Os valores mudaram depois da conferência">
                Na hora de conferir, a retirada era {formatarMoeda(Number(d.ultima.total_retirada))} e o declarado, {formatarMoeda(Number(d.ultima.total_declarado))}. Confira de novo e marque “Conferido”.
              </Aviso>
            )}
            {podeConferir && <ConferenciaRetiradaForm key={query(params)} action={salvarConferenciaRetirada} filtros={params} conferido={d.situacao === "conferido"} />}
          </div>
        </Painel>
      )}

      <Painel id="comentarios" titulo="Comentários" descricao="Conferências e comentários salvos desta filial (o mais recente primeiro)">
        {d.conferencias.length === 0 ? (
          <EstadoVazio compacto titulo="Nenhum comentário ainda" />
        ) : (
          <ul className="divide-y border-t">
            {d.conferencias.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 px-5 py-3 text-sm sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p>
                    {c.conferido && (
                      <Status tom="sucesso" className="mr-2">
                        Conferido
                      </Status>
                    )}
                    {c.comentario ?? <span className="text-muted-foreground">Sem comentário</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Retirada {formatarData(c.retirada_de)}–{formatarData(c.retirada_ate)} · depósito {formatarData(c.deposito_de)}–{formatarData(c.deposito_ate)} · retirada {formatarMoeda(Number(c.total_retirada))} · declarado{" "}
                    {formatarMoeda(Number(c.total_declarado))} · diferença <span className={tomDiferenca(Number(c.diferenca))}>{formatarMoeda(Number(c.diferenca))}</span>
                  </p>
                </div>
                <p className="shrink-0 text-xs text-muted-foreground">
                  {c.criado_por_nome ?? "—"} · {formatarDataHora(c.criado_em)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Painel>
    </div>
  );
}

function Cartao({ rotulo, valor, nota, tom }: { rotulo: string; valor: string; nota?: string; tom?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="rotulo">{rotulo}</p>
      <p className={`mt-1.5 numero-sm ${tom ?? ""}`}>{valor}</p>
      {nota && <p className="text-xs text-muted-foreground">{nota}</p>}
    </div>
  );
}
