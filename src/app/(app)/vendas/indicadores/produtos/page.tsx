import Link from "next/link";
import { ArrowLeft, Download, PackageSearch } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { PageHeader } from "@/components/layout/page-header";
import { Paginacao } from "@/components/layout/paginacao";
import { EstadoVazio } from "@/components/layout/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { filiaisClick } from "@/lib/data/click";
import {
  ABAS_PRODUTOS,
  contagemProdutosClick,
  ehListaDaFoto,
  filialClickDoBranch,
  lojasComProdutosClick,
  listarProdutosClick,
  ORDENS_PRODUTOS,
  type ContagemProdutos,
  type ProdutoFoto,
  type ProdutoMes,
} from "@/lib/data/click-produtos";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { formatarData } from "@/lib/formatos";
import { cn } from "cn";
import { AbasVendas, decimal, inteiro, moeda, pct } from "../../comum";
import { DIAS_PARADO, lerFiltroProdutos, mesesProdutos, paramsDoFiltro } from "./filtro";

export const metadata = { title: "Produtos (Click)" };

const TAMANHO = 50;
const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const rotuloMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]}/${mes.slice(0, 4)}`;
const qtdTxt = (v: number) => (Number.isInteger(v) ? inteiro(v) : decimal(v, 1));

const contagemDaAba = (c: ContagemProdutos | null, aba: string) => (c ? (c as unknown as Record<string, number>)[aba] : null);

export default async function ProdutosClickPage({ searchParams }: PageProps<"/vendas/indicadores/produtos">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/vendas/indicadores"), searchParams]);
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const hoje = hojeNoBrasil();
  const gerente = sessao.papel === "gerente";
  const filialFixa = gerente ? await filialClickDoBranch(sessao.branchId) : null;
  const f = lerFiltroProdutos(get, hoje, filialFixa);
  const pagina = Math.max(1, Number(get("pagina")) || 1);

  const [filiais, lojas, contagem, lista] = await Promise.all([
    filiaisClick(),
    lojasComProdutosClick(),
    contagemProdutosClick(f.filial, f.mes, f.diasParado),
    listarProdutosClick(f, (pagina - 1) * TAMANHO, pagina * TAMANHO - 1),
  ]);
  const codLoja = (n: number) => filiais.get(n)?.codigo ?? `F${String(n).padStart(3, "0")}`;
  const nomeLoja = (n: number) => filiais.get(n)?.nome ?? `Filial ${n}`;
  const paginas = Math.max(1, Math.ceil(lista.total / TAMANHO));
  const porLoja = f.filial === null;
  const daFoto = ehListaDaFoto(f.aba);
  const params = paramsDoFiltro(f);
  const linkAba = (aba: string) => `/vendas/indicadores/produtos?${new URLSearchParams(paramsDoFiltro({ ...f, aba: aba as typeof f.aba, ordem: ORDENS_PRODUTOS[aba as typeof f.aba][0].chave })).toString()}`;
  const planilha = `/vendas/indicadores/produtos/planilha?${new URLSearchParams(params).toString()}`;
  const meses = mesesProdutos(hoje);
  const abaInfo = ABAS_PRODUTOS.find((a) => a.chave === f.aba)!;
  const semDados = !lojas.length;

  const colunaLoja = (filial: number) =>
    porLoja ? (
      <TableCell className="whitespace-nowrap">
        <span className="font-mono text-xs">{codLoja(filial)}</span>
      </TableCell>
    ) : null;
  const produto = (p: { cdprod: string; descricao: string; fabricante: string; ean?: string | null }) => (
    <TableCell className="min-w-56">
      <span className="text-sm">{p.descricao || "(sem descrição)"}</span>
      <span className="block text-[11px] text-muted-foreground">
        cód. {p.cdprod}
        {p.ean ? ` · ${p.ean}` : ""} · {p.fabricante || "sem fabricante"}
      </span>
    </TableCell>
  );

  return (
    <>
      <PageHeader
        eyebrow="Vendas"
        titulo="Produtos (Click)"
        descricao="Em falta, parados, excesso, margem negativa e mais vendidos, produto a produto, com os números do Click. Sem limite: busque, ordene, mude de página ou baixe a planilha inteira."
        acoes={
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/vendas/indicadores${f.filial !== null ? `?loja=${f.filial}` : ""}`} />}>
            <ArrowLeft data-icon="inline-start" />
            Indicadores
          </Button>
        }
      />
      <AbasVendas ativa="/vendas/indicadores" papel={sessao.papel} />

      <nav aria-label="Listas" className="mb-4 flex flex-wrap gap-2">
        {ABAS_PRODUTOS.map((a) => {
          const qtd = contagemDaAba(contagem, a.chave);
          return (
            <Link
              key={a.chave}
              href={linkAba(a.chave)}
              aria-current={a.chave === f.aba ? "page" : undefined}
              title={a.dica}
              className={cn("rounded-lg border px-3 py-1.5 text-sm", a.chave === f.aba ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40")}
            >
              {a.rotulo}
              {qtd !== null && <span className={cn("ml-1.5 text-xs tabular-nums", a.chave === f.aba ? "opacity-80" : "text-muted-foreground")}>{inteiro(qtd)}</span>}
            </Link>
          );
        })}
      </nav>

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3">
        <input type="hidden" name="aba" value={f.aba} />
        {!gerente && (
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Loja</span>
            <SelectNativo name="loja" defaultValue={f.filial === null ? "" : String(f.filial)} className="w-60">
              <option value="">Todas</option>
              {lojas.map((l) => (
                <option key={l.filial} value={String(l.filial)}>
                  {codLoja(l.filial)} · {nomeLoja(l.filial)}
                </option>
              ))}
            </SelectNativo>
          </label>
        )}
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Buscar</span>
          <Input name="busca" defaultValue={f.busca} placeholder="descrição, fabricante, código ou EAN" className="w-72" />
        </label>
        {f.aba === "parados" && (
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Sem venda há mais de</span>
            <SelectNativo name="dias" defaultValue={String(f.diasParado)} className="w-32">
              {DIAS_PARADO.map((d) => (
                <option key={d} value={String(d)}>
                  {d} dias
                </option>
              ))}
            </SelectNativo>
          </label>
        )}
        {(f.aba === "margem" || f.aba === "vendidos") && (
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Mês</span>
            <SelectNativo name="mes" defaultValue={f.mes.slice(0, 7)} className="w-32">
              {meses.map((m, i) => (
                <option key={m} value={m.slice(0, 7)}>
                  {rotuloMes(m)}
                  {i === 0 ? " (parcial)" : ""}
                </option>
              ))}
            </SelectNativo>
          </label>
        )}
        {f.aba === "margem" && (
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Mostrar</span>
            <SelectNativo name="tipo" defaultValue={f.tipoMargem} className="w-48">
              <option value="todos">Negativa e custo suspeito</option>
              <option value="negativa">Só margem negativa</option>
              <option value="suspeito">Só custo suspeito</option>
            </SelectNativo>
          </label>
        )}
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Ordem</span>
          <SelectNativo name="ordem" defaultValue={f.ordem} className="w-48">
            {ORDENS_PRODUTOS[f.aba].map((o) => (
              <option key={o.chave} value={o.chave}>
                {o.rotulo}
              </option>
            ))}
          </SelectNativo>
        </label>
        <Button type="submit">Pesquisar</Button>
        {lista.total > 0 && (
          <Button variant="outline" nativeButton={false} render={<a href={planilha} />}>
            <Download data-icon="inline-start" />
            Baixar planilha
          </Button>
        )}
      </form>

      <section className="rounded-xl border bg-card">
        <header className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-3">
          <div>
            <h2 className="text-sm font-semibold">
              {abaInfo.rotulo} — {f.filial === null ? (sessao.papel === "coordenador" ? "todas as lojas da regional" : "todas as lojas") :`${codLoja(f.filial)} ${nomeLoja(f.filial)}`}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {abaInfo.dica}{" "}
              {daFoto
                ? contagem?.dataFoto
                  ? `Foto do estoque de ${formatarData(contagem.dataFoto)}.`
                  : ""
                : `Venda de ${rotuloMes(f.mes)}${f.mes === meses[0] ? " até ontem" : ""}${f.filial === null ? (sessao.papel === "coordenador" ? `, a regional ${sessao.regional ?? ""}`.trimEnd() : ", a rede inteira") : ""}.`}
            </p>
          </div>
          {contagem && (
            <p className="text-xs text-muted-foreground">
              {f.aba === "falta" && <>Perda somada: {moeda(contagem.perda)}</>}
              {f.aba === "parados" && <>Estoque parado: {moeda(contagem.estoqueParado)}</>}
              {f.aba === "excesso" && <>Excesso somado: {moeda(contagem.valorExcesso)}</>}
            </p>
          )}
        </header>

        {semDados ? (
          <EstadoVazio
            icone={PackageSearch}
            titulo="O robô ainda não trouxe os produtos do Click"
            descricao="Todo dia de manhã ele busca a foto do estoque por produto de cada loja. O administrador também pode buscar agora, no fim da tela de Indicadores."
          />
        ) : lista.total === 0 ? (
          <EstadoVazio compacto icone={PackageSearch} titulo="Nenhum produto nesta lista" descricao={f.busca ? "Tente outra busca." : undefined} />
        ) : (
          <div className="overflow-x-auto">
            <Table className="text-[13px] [&_td]:px-2 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 [&_th]:px-2 [&_th:first-child]:pl-5 [&_th:last-child]:pr-5">
              {f.aba === "falta" && <TabelaFalta linhas={lista.foto} porLoja={porLoja} produto={produto} colunaLoja={colunaLoja} />}
              {f.aba === "parados" && <TabelaParados linhas={lista.foto} porLoja={porLoja} produto={produto} colunaLoja={colunaLoja} />}
              {f.aba === "excesso" && <TabelaExcesso linhas={lista.foto} porLoja={porLoja} produto={produto} colunaLoja={colunaLoja} />}
              {(f.aba === "margem" || f.aba === "vendidos") && <TabelaMes linhas={lista.mes} produto={produto} margem={f.aba === "margem"} inicio={(pagina - 1) * TAMANHO} />}
            </Table>
          </div>
        )}
        {lista.total > TAMANHO && (
          <div className="border-t px-5 py-3">
            <Paginacao pagina={pagina} paginas={paginas} total={lista.total} tamanho={TAMANHO} params={params} />
          </div>
        )}
      </section>

      <p className="mt-3 text-xs text-muted-foreground">
        Demanda = venda média de 30 dias do Click (MediaF). Perda = a venda que não aconteceu por falta, em R$. &quot;Zerado desde&quot; conta a partir das fotos que o portal
        guardou (começou em 04/12/2026); antes disso aparece a data da primeira foto. Estoque, excesso e perda a preço de custo.
      </p>
    </>
  );
}

type Comum = {
  linhas: ProdutoFoto[];
  porLoja: boolean;
  produto: (p: ProdutoFoto) => React.ReactNode;
  colunaLoja: (filial: number) => React.ReactNode;
};

function TabelaFalta({ linhas, porLoja, produto, colunaLoja }: Comum) {
  return (
    <>
      <TableHeader>
        <TableRow>
          <TableHead>Produto</TableHead>
          {porLoja && <TableHead>Loja</TableHead>}
          <TableHead className="hidden md:table-cell">Linha</TableHead>
          <TableHead className="text-center">Curva</TableHead>
          <TableHead className="text-right">Demanda 30d</TableHead>
          <TableHead className="text-right">Perda</TableHead>
          <TableHead className="text-right">Zerado desde</TableHead>
          <TableHead className="hidden text-right lg:table-cell">Últ. entrada</TableHead>
          <TableHead className="hidden text-right lg:table-cell">Últ. venda</TableHead>
          <TableHead className="hidden xl:table-cell">Comprador</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {linhas.map((p) => (
          <TableRow key={`${p.filial}-${p.cdprod}`}>
            {produto(p)}
            {colunaLoja(p.filial)}
            <TableCell className="hidden md:table-cell">{p.linha}</TableCell>
            <TableCell className="text-center">{p.curva || "—"}</TableCell>
            <TableCell className="text-right tabular-nums">
              {decimal(p.demandaUn, 1)} un
              <span className="block text-[11px] text-muted-foreground">{moeda(p.demanda)}</span>
            </TableCell>
            <TableCell className="text-right font-medium tabular-nums text-red-700">{moeda(p.perda)}</TableCell>
            <TableCell className="text-right tabular-nums">{p.zeradoVistoEm ? formatarData(p.zeradoVistoEm) : "—"}</TableCell>
            <TableCell className="hidden text-right tabular-nums lg:table-cell">{p.ultEntrada ? formatarData(p.ultEntrada) : "—"}</TableCell>
            <TableCell className="hidden text-right tabular-nums lg:table-cell">{p.ultVenda ? formatarData(p.ultVenda) : "—"}</TableCell>
            <TableCell className="hidden xl:table-cell">{p.comprador || "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </>
  );
}

function TabelaParados({ linhas, porLoja, produto, colunaLoja }: Comum) {
  return (
    <>
      <TableHeader>
        <TableRow>
          <TableHead>Produto</TableHead>
          {porLoja && <TableHead>Loja</TableHead>}
          <TableHead className="hidden md:table-cell">Linha</TableHead>
          <TableHead className="text-right">Unidades</TableHead>
          <TableHead className="text-right">Estoque</TableHead>
          <TableHead className="text-right">Dias parado</TableHead>
          <TableHead className="hidden text-right lg:table-cell">Últ. venda</TableHead>
          <TableHead className="hidden text-right lg:table-cell">Últ. entrada</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {linhas.map((p) => (
          <TableRow key={`${p.filial}-${p.cdprod}`}>
            {produto(p)}
            {colunaLoja(p.filial)}
            <TableCell className="hidden md:table-cell">{p.linha}</TableCell>
            <TableCell className="text-right tabular-nums">{qtdTxt(p.qtd)}</TableCell>
            <TableCell className="text-right font-medium tabular-nums">{moeda(p.estoque)}</TableCell>
            <TableCell className={cn("text-right tabular-nums", (p.diasParado ?? 0) > 365 && "font-semibold text-red-700")}>{p.diasParado === null ? "—" : inteiro(p.diasParado)}</TableCell>
            <TableCell className="hidden text-right tabular-nums lg:table-cell">{p.ultVenda ? formatarData(p.ultVenda) : "nunca"}</TableCell>
            <TableCell className="hidden text-right tabular-nums lg:table-cell">{p.ultEntrada ? formatarData(p.ultEntrada) : "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </>
  );
}

function TabelaExcesso({ linhas, porLoja, produto, colunaLoja }: Comum) {
  return (
    <>
      <TableHeader>
        <TableRow>
          <TableHead>Produto</TableHead>
          {porLoja && <TableHead>Loja</TableHead>}
          <TableHead className="hidden md:table-cell">Linha</TableHead>
          <TableHead className="text-right">Unidades</TableHead>
          <TableHead className="text-right">Estoque</TableHead>
          <TableHead className="text-right">Excesso</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Un. em excesso</TableHead>
          <TableHead className="hidden text-right md:table-cell">Demanda 30d</TableHead>
          <TableHead className="text-right">Cobertura</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {linhas.map((p) => {
          const cobertura = p.demandaUn > 0 ? (p.qtd / p.demandaUn) * 30 : null;
          return (
            <TableRow key={`${p.filial}-${p.cdprod}`}>
              {produto(p)}
              {colunaLoja(p.filial)}
              <TableCell className="hidden md:table-cell">{p.linha}</TableCell>
              <TableCell className="text-right tabular-nums">{qtdTxt(p.qtd)}</TableCell>
              <TableCell className="text-right tabular-nums">{moeda(p.estoque)}</TableCell>
              <TableCell className="text-right font-medium tabular-nums text-amber-700">{moeda(p.excesso)}</TableCell>
              <TableCell className="hidden text-right tabular-nums sm:table-cell">{qtdTxt(p.qtdExcesso)}</TableCell>
              <TableCell className="hidden text-right tabular-nums md:table-cell">{decimal(p.demandaUn, 1)} un</TableCell>
              <TableCell className="text-right tabular-nums">{cobertura === null ? "sem venda" : `${inteiro(cobertura)} d`}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </>
  );
}

function TabelaMes({ linhas, produto, margem, inicio }: { linhas: ProdutoMes[]; produto: (p: ProdutoMes) => React.ReactNode; margem: boolean; inicio: number }) {
  return (
    <>
      <TableHeader>
        <TableRow>
          {!margem && <TableHead className="w-12">#</TableHead>}
          <TableHead>Produto</TableHead>
          <TableHead className="hidden md:table-cell">Linha</TableHead>
          <TableHead className="text-right">Venda</TableHead>
          <TableHead className="text-right">Unidades</TableHead>
          <TableHead className="text-right">Margem R$</TableHead>
          <TableHead className="text-right">Margem %</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Custo un.</TableHead>
          {margem && <TableHead>Situação</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {linhas.map((p, i) => {
          const mpct = p.venda > 0 ? (p.margem / p.venda) * 100 : null;
          const negativa = p.margem < 0;
          return (
            <TableRow key={`${p.filial}-${p.cdprod}`}>
              {!margem && <TableCell className="text-xs font-semibold text-muted-foreground tabular-nums">{inicio + i + 1}º</TableCell>}
              {produto(p)}
              <TableCell className="hidden md:table-cell">{p.linha}</TableCell>
              <TableCell className="text-right tabular-nums">{moeda(p.venda)}</TableCell>
              <TableCell className="text-right tabular-nums">{qtdTxt(p.itens)}</TableCell>
              <TableCell className={cn("text-right tabular-nums", negativa && "font-medium text-red-700")}>{moeda(p.margem)}</TableCell>
              <TableCell className={cn("text-right tabular-nums", negativa ? "text-red-700" : margem ? "text-amber-700" : "")}>{pct(mpct, 1)}</TableCell>
              <TableCell className="hidden text-right tabular-nums sm:table-cell">{p.custoUn === null ? "—" : moeda(p.custoUn)}</TableCell>
              {margem && <TableCell className="whitespace-nowrap text-xs">{negativa ? "Margem negativa" : "Custo suspeito"}</TableCell>}
            </TableRow>
          );
        })}
      </TableBody>
    </>
  );
}
