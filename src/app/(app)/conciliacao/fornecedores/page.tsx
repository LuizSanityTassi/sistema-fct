import Link from "next/link";
import { BarraFiltros, BuscaFiltro } from "@/components/form/filtros";
import { Indisponivel } from "@/components/layout/indisponivel";
import { PageHeader } from "@/components/layout/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { criarLeitor } from "@/lib/data/consulta";
import { formatarRaiz, LIMITE_LISTA, listarFornecedores } from "@/lib/data/fornecedores";
import { formatarData, formatarMoeda, pluralizar } from "@/lib/formatos";
import { textoDe } from "@/lib/validacao/parametros";

export const metadata = { title: "Fornecedores" };

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

export default async function FornecedoresPage({ searchParams }: PageProps<"/conciliacao/fornecedores">) {
  const [, sp] = await Promise.all([exigirAcesso("/conciliacao/fornecedores"), searchParams]);
  const q = textoDe(sp, "q").slice(0, 80);
  const { ler } = criarLeitor("conciliacao/fornecedores");
  const lista = await ler("os fornecedores", () => listarFornecedores(q));

  return (
    <>
      <PageHeader eyebrow="DDA x Trier" titulo="Fornecedores" descricao="Cada fornecedor pela raiz do CNPJ: quantos boletos já passaram pela conciliação, quanto bateu direto, faixa normal de valores, bancos e CNPJs usados. É daqui que saem os avisos de “fora do padrão”." />

      <BarraFiltros limpar={q && "/conciliacao/fornecedores"}>
        <BuscaFiltro defaultValue={q} placeholder="Nome do beneficiário, fornecedor no Trier ou CNPJ" aria-label="Buscar fornecedor" />
      </BarraFiltros>

      {!lista ? (
        <div className="rounded-xl border bg-card">
          <Indisponivel oque="os fornecedores" className="border-t-0" />
        </div>
      ) : (
      <div className="rounded-xl border bg-card">
        <p className="px-4 py-3 text-xs text-muted-foreground">
          {lista.length >= LIMITE_LISTA ? `Os ${LIMITE_LISTA} fornecedores com boleto mais recente. Para achar outro, busque pelo nome ou CNPJ.` : pluralizar(lista.length, "fornecedor", "fornecedores")}
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fornecedor</TableHead>
              <TableHead className="text-right">Boletos</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="hidden text-right md:table-cell">Bateram direto</TableHead>
              <TableHead className="hidden text-right md:table-cell">Divergências</TableHead>
              <TableHead className="text-right">Fora do padrão</TableHead>
              <TableHead className="hidden text-right lg:table-cell">CNPJs / bancos</TableHead>
              <TableHead className="hidden lg:table-cell">Último vencimento</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lista.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="vazio">
                  {q ? "Nenhum fornecedor com esse nome ou CNPJ." : "Nenhum boleto passou pela conciliação ainda. Faça uma conciliação e os fornecedores aparecem aqui."}
                </TableCell>
              </TableRow>
            ) : (
              lista.map((f) => (
                <TableRow key={f.raiz}>
                  <TableCell>
                    <Link href={`/conciliacao/fornecedores/${f.raiz}`} className="font-medium hover:underline">
                      {f.nome ?? "—"}
                    </Link>
                    <p className="font-mono text-xs text-muted-foreground">{formatarRaiz(f.raiz)}</p>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{f.qtd}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatarMoeda(f.total)}</TableCell>
                  <TableCell className="hidden text-right tabular-nums text-emerald-700 md:table-cell">{pct(f.exatos, f.qtd)}</TableCell>
                  <TableCell className={`hidden text-right tabular-nums md:table-cell ${f.divergencias ? "text-amber-700" : "text-muted-foreground"}`}>{f.divergencias}</TableCell>
                  <TableCell className={`text-right tabular-nums ${f.fora_padrao ? "font-semibold text-orange-700" : "text-muted-foreground"}`}>{f.fora_padrao || "—"}</TableCell>
                  <TableCell className="hidden text-right tabular-nums text-muted-foreground lg:table-cell">
                    {f.cnpjs} / {f.bancos}
                  </TableCell>
                  <TableCell className="hidden tabular-nums text-muted-foreground lg:table-cell">{formatarData(f.ultimo_venc)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      )}
    </>
  );
}
