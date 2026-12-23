import Link from "next/link";
import { Repeat, ShoppingBasket } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Indicador, Painel } from "@/components/layout/painel";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { analisarCesta, opcoesCesta, TIPOS_ALVO, type LinhaCesta, type PorCesta, type TipoAlvo } from "@/lib/data/crm-cesta";
import { hojeNoBrasil, somarDias } from "@/lib/data/vendas";
import { createClient } from "@/lib/supabase/server";
import { ehChaveDe } from "@/lib/validacao/parametros";
import { cn } from "cn";
import { AbasVendas, decimal, inteiro, moeda, pct } from "../../comum";
import { CamposPeriodo, lerPeriodoVendas } from "../../periodo";
import { CampoAlvo } from "./campo-alvo";

export const metadata = { title: "Cesta (CRM)" };

const JANELAS = [15, 30, 60, 90] as const;
const ORDENS = { ligacao: "Mais ligados ao alvo", n: "Mais comprados" } as const;
type Ordem = keyof typeof ORDENS;
const LINHAS = 25;
const br = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");

/** "3,5×" em verde quando bem acima do normal; abaixo de 1 fica apagado. */
function Ligacao({ v }: { v: number | null }) {
  if (v === null) return <span className="text-muted-foreground">—</span>;
  return <span className={cn("tabular-nums", v >= 3 ? "font-semibold text-emerald-700" : v >= 1.5 ? "text-emerald-700" : v < 1 ? "text-muted-foreground" : "")}>{decimal(v, 1)}×</span>;
}

/** Na ordem por ligação, só entra o que tem volume para confiar: 2% das compras/clientes com o alvo (mínimo 3). */
const minimoLigacao = (total: number) => Math.max(3, Math.ceil(total * 0.02));

function TabelaCesta({ linhas, ordem, minimo, por, alvos, coluna, colunaPct, colunaBase }: { linhas: LinhaCesta[]; ordem: Ordem; minimo: number; por: PorCesta; alvos: Set<string>; coluna: string; colunaPct: string; colunaBase: string }) {
  const ordenadas = [...linhas]
    .filter((l) => ordem === "n" || l.n >= minimo)
    .sort((a, b) => (ordem === "n" ? b.n - a.n : (b.ligacao ?? 0) - (a.ligacao ?? 0) || b.n - a.n))
    .slice(0, LINHAS);
  if (!ordenadas.length) return <EstadoVazio compacto titulo="Nada para mostrar" descricao={ordem === "n" ? "Poucas compras para comparar: aumente o período ou tire o filtro de filial." : `Nenhum item com pelo menos ${minimo} ${coluna.toLowerCase()} para medir a ligação. Veja em “Mais comprados” ou aumente o período.`} />;
  return (
    <Table className="text-[13px]">
      <TableHeader>
        <TableRow>
          <TableHead className="w-10 pl-5">#</TableHead>
          <TableHead>{por === "categoria" ? "Categoria" : "Produto"}</TableHead>
          <TableHead className="text-right">{coluna}</TableHead>
          <TableHead className="text-right">{colunaPct}</TableHead>
          <TableHead className="hidden text-right sm:table-cell">{colunaBase}</TableHead>
          <TableHead className="pr-5 text-right">Ligação</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ordenadas.map((l, i) => (
          <TableRow key={l.k}>
            <TableCell className="pl-5 text-xs font-semibold text-muted-foreground tabular-nums">{i + 1}º</TableCell>
            <TableCell>
              {l.nome ?? l.k}
              {alvos.has(l.k) && <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-medium text-sky-800">recompra</span>}
              {por === "produto" && l.categoria && <span className="block text-[11px] text-muted-foreground">{l.categoria}</span>}
            </TableCell>
            <TableCell className="text-right tabular-nums">{inteiro(l.n)}</TableCell>
            <TableCell className="text-right tabular-nums">{pct(l.pct, 1)}</TableCell>
            <TableCell className="hidden text-right tabular-nums text-muted-foreground sm:table-cell">{pct(l.base_pct, 2)}</TableCell>
            <TableCell className="pr-5 text-right">
              <Ligacao v={l.ligacao} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

// a conta da cesta é feita no banco; num período grande pode levar alguns segundos
export const maxDuration = 60;

export default async function CestaPage({ searchParams }: PageProps<"/vendas/crm/cesta">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/vendas/crm/cesta"), searchParams]);
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k].trim() : "");
  const ontem = somarDias(hojeNoBrasil(), -1);
  const supabase = await createClient();
  const [opcoes, { data: filiais }] = await Promise.all([opcoesCesta(), supabase.from("branches").select("codigo, nome").like("codigo", "F%").eq("ativo", true).order("codigo")]);
  // sem período escolhido: todos os dias que já têm itens (o histórico vai crescendo)
  const periodo = lerPeriodoVendas(!s("ver") && opcoes.de && opcoes.ate ? { ...sp, ver: "dia", de: opcoes.de, ate: opcoes.ate } : sp, ontem);
  const { de, ate } = periodo;
  const tipo: TipoAlvo = ehChaveDe(TIPOS_ALVO, s("tipo")) ? (s("tipo") as TipoAlvo) : "nome";
  const alvo = s("alvo").slice(0, 80);
  const por: PorCesta = s("por") === "categoria" ? "categoria" : "produto";
  const janela = JANELAS.includes(Number(s("janela")) as (typeof JANELAS)[number]) ? Number(s("janela")) : 60;
  const ordem: Ordem = ehChaveDe(ORDENS, s("ordem")) ? (s("ordem") as Ordem) : "ligacao";
  const filial = /^F\d{3}$/i.test(s("filial")) ? s("filial").toUpperCase() : "";

  const resultado = alvo ? await analisarCesta({ de, ate, tipo, alvo, filial: filial || null, por, janela }) : null;
  const dados = resultado?.ok ? resultado.dados : null;
  const r = dados?.resumo;
  const alvos = new Set((dados?.alvo ?? []).map((a) => String(a.cod)));
  const alvoTexto = tipo === "nome" ? `“${alvo}”` : alvo;

  const extra = `${alvo ? `&tipo=${tipo}&alvo=${encodeURIComponent(alvo)}` : ""}${por !== "produto" ? `&por=${por}` : ""}${janela !== 60 ? `&janela=${janela}` : ""}${filial ? `&filial=${filial}` : ""}`;
  const params = new URLSearchParams({ ver: periodo.ver, mes: periodo.mes, de, ate, tipo, alvo, por, janela: String(janela), ...(filial ? { filial } : {}) });
  const linkOrdem = (o: Ordem) => `/vendas/crm/cesta?${params.toString()}&ordem=${o}`;
  const pctVolta = r && r.clientes_alvo ? (r.voltaram / r.clientes_alvo) * 100 : null;
  const pctVoltaTodos = r && r.clientes_todos ? (r.voltaram_todos / r.clientes_todos) * 100 : null;
  const poucoTempo = r?.dias_volta_max !== null && r?.dias_volta_max !== undefined && r.dias_volta_max < janela;

  return (
    <>
      <PageHeader
        eyebrow="Vendas"
        titulo="Cesta (CRM)"
        descricao="O que o cliente leva junto com um produto e o que compra quando volta. Vem das vendas do Bunker com os itens; o cliente aparece só como um código embaralhado (sem CPF, nome ou telefone). Só entram as vendas com cliente identificado na parte da volta."
      />
      <AbasVendas ativa="/vendas/crm/cesta" papel={sessao.papel} />

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3">
        <CampoAlvo tipo={tipo} alvo={alvo} categorias={opcoes.categorias} subcategorias={opcoes.subcategorias} laboratorios={opcoes.laboratorios} />
        <CamposPeriodo p={periodo} rota="/vendas/crm/cesta" extra={extra} />
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Filial</span>
          <SelectNativo name="filial" defaultValue={filial} className="w-44">
            <option value="">Rede toda</option>
            {(filiais ?? []).map((f) => (
              <option key={f.codigo} value={f.codigo}>
                {f.codigo} · {f.nome}
              </option>
            ))}
          </SelectNativo>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Agrupar por</span>
          <SelectNativo name="por" defaultValue={por} className="w-32">
            <option value="produto">Produto</option>
            <option value="categoria">Categoria</option>
          </SelectNativo>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Volta em até</span>
          <SelectNativo name="janela" defaultValue={String(janela)} className="w-28">
            {JANELAS.map((j) => (
              <option key={j} value={j}>
                {j} dias
              </option>
            ))}
          </SelectNativo>
        </label>
        {ordem !== "ligacao" && <input type="hidden" name="ordem" value={ordem} />}
        <Button type="submit">Analisar</Button>
        <p className="ml-auto self-center text-xs text-muted-foreground">
          {periodo.texto} · dados com itens de {br(opcoes.de)} a {br(opcoes.ate)}
        </p>
      </form>

      {!alvo ? (
        <section className="rounded-xl border bg-card">
          <EstadoVazio icone={ShoppingBasket} titulo="Escolha o que analisar" descricao="Digite parte do nome do produto (ex.: pampers) ou escolha uma categoria ou um laboratório e clique em Analisar." />
        </section>
      ) : resultado && !resultado.ok ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          {resultado.erro}
        </div>
      ) : !dados || !r || !r.vendas_alvo ? (
        <section className="rounded-xl border bg-card">
          <EstadoVazio icone={ShoppingBasket} titulo={`Nenhuma compra com ${alvoTexto} nesse período`} descricao={r && !r.produtos_alvo ? "Nenhum produto tem esse nome: tente uma palavra só, como aparece no cupom (ex.: PAMPERS, PROT SOL)." : "Tente outro período ou a rede toda."} />
        </section>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Indicador rotulo="Compras com o alvo" valor={inteiro(r.vendas_alvo)} detalhe={`${pct((r.vendas_alvo / r.vendas) * 100, 2)} das ${inteiro(r.vendas)} compras · ${inteiro(r.produtos_alvo)} produtos`} />
            <Indicador rotulo="Ticket médio" valor={moeda(r.ticket_alvo)} detalhe={`Média geral ${moeda(r.ticket_geral)} · ${decimal(r.itens_alvo, 1)} itens por compra (geral ${decimal(r.itens_geral, 1)})`} />
            <Indicador rotulo="Clientes identificados" valor={inteiro(r.clientes_alvo)} detalhe="levaram o alvo no período" />
            <Indicador
              rotulo={`Voltaram em até ${janela} dias`}
              valor={pct(pctVolta, 1)}
              detalhe={`${inteiro(r.voltaram)} clientes · mediana ${r.dias_mediana === null ? "—" : `${decimal(r.dias_mediana, 0)} dias`} até voltar · todos os clientes: ${pct(pctVoltaTodos, 1)}`}
            />
          </div>

          {poucoTempo && (
            <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <strong className="font-semibold">Pouco tempo para ver a volta:</strong> os itens só existem até {br(opcoes.ate)}, então a volta foi olhada em no máximo {inteiro(r.dias_volta_max)} dias (não {janela}). Os números da volta ainda são baixos e vão crescer com o histórico.
            </div>
          )}

          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Ordenar:</span>
            {(Object.keys(ORDENS) as Ordem[]).map((o) => (
              <Link key={o} href={linkOrdem(o)} aria-current={ordem === o ? "page" : undefined} className={`rounded-full border px-3 py-1 ${ordem === o ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40"}`}>
                {ORDENS[o]}
              </Link>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Painel titulo={`Na mesma compra que ${alvoTexto}`} icone={ShoppingBasket} descricao={`Das compras com o alvo, em quantas o item também foi. Ligação = quantas vezes mais que o normal (em todas as compras). Acima de 1,5× é companhia de verdade, não só item que todo mundo leva. Em “Mais ligados”, só entra item em pelo menos ${inteiro(minimoLigacao(r.vendas_alvo))} compras.`}>
              <TabelaCesta linhas={dados.junto} ordem={ordem} minimo={minimoLigacao(r.vendas_alvo)} por={por} alvos={alvos} coluna="Compras" colunaPct="% c/ alvo" colunaBase="% em todas" />
            </Painel>
            <Painel titulo={`Quando volta (até ${janela} dias)`} icone={Repeat} descricao="Dos clientes que levaram o alvo, quantos compraram o item numa compra seguinte, contra todos os clientes identificados na volta deles. “recompra” = o próprio alvo.">
              <TabelaCesta linhas={dados.depois} ordem={ordem} minimo={minimoLigacao(r.clientes_alvo)} por={por} alvos={alvos} coluna="Clientes" colunaPct="% dos clientes" colunaBase="% de todos" />
            </Painel>
          </div>

          <details className="mt-4 rounded-xl border bg-card px-5 py-3 text-sm">
            <summary className="cursor-pointer font-medium">Produtos analisados ({inteiro(r.produtos_alvo)})</summary>
            <ul className="mt-2 grid gap-1 text-[13px] sm:grid-cols-2">
              {dados.alvo.map((a) => (
                <li key={a.cod} className="flex justify-between gap-3">
                  <span>
                    {a.nome} <span className="text-[11px] text-muted-foreground">{a.categoria}</span>
                  </span>
                  <span className="tabular-nums text-muted-foreground">{inteiro(a.vendas)} compras</span>
                </li>
              ))}
            </ul>
            {r.produtos_alvo > dados.alvo.length && <p className="mt-2 text-xs text-muted-foreground">Mostrando os {dados.alvo.length} mais vendidos.</p>}
          </details>
        </>
      )}
    </>
  );
}
