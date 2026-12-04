import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { getSessao } from "@/lib/auth/session";
import { filiaisClick } from "@/lib/data/click";
import { ABAS_PRODUTOS, filialClickDoBranch, todosProdutosClick } from "@/lib/data/click-produtos";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { podeAcessar } from "@/lib/nav";
import { lerFiltroProdutos } from "../filtro";

// A lista inteira de produtos do Click (a aba e os filtros da tela) em Excel. Quem vê a tela de Indicadores baixa; o
// banco filtra de novo (gerente só a loja dele).
export const maxDuration = 60;

const br = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

export async function GET(req: Request) {
  const sessao = await getSessao();
  if (!podeAcessar(sessao.papel, "/vendas/indicadores", sessao.telasExtras, sessao.bloqueios)) return NextResponse.json({ erro: "Sem acesso." }, { status: 403 });
  const url = new URL(req.url);
  const get = (k: string) => url.searchParams.get(k) ?? "";
  const filialFixa = sessao.papel === "gerente" ? await filialClickDoBranch(sessao.branchId) : null;
  const f = lerFiltroProdutos(get, hojeNoBrasil(), filialFixa);
  const [{ foto, mes }, filiais] = await Promise.all([todosProdutosClick(f), filiaisClick()]);
  const loja = (n: number) => (n === 0 ? "Rede" : (filiais.get(n)?.codigo ?? `F${String(n).padStart(3, "0")}`));

  const linhas =
    f.aba === "margem" || f.aba === "vendidos"
      ? mes.map((p) => ({
          Loja: loja(p.filial),
          Código: p.cdprod,
          Produto: p.descricao,
          Fabricante: p.fabricante,
          Linha: p.linha,
          Venda: p.venda,
          Unidades: p.itens,
          "Margem R$": p.margem,
          "Margem %": p.venda > 0 ? Math.round((p.margem / p.venda) * 10_000) / 100 : null,
          "Custo un.": p.custoUn,
        }))
      : foto.map((p) => ({
          Loja: loja(p.filial),
          Código: p.cdprod,
          EAN: p.ean ?? "",
          Produto: p.descricao,
          Fabricante: p.fabricante,
          Linha: p.linha,
          Curva: p.curva,
          Comprador: p.comprador,
          Unidades: p.qtd,
          "Estoque R$": p.estoque,
          "Demanda 30d (un)": p.demandaUn,
          "Demanda 30d R$": p.demanda,
          "Perda R$": p.perda,
          "Excesso R$": p.excesso,
          "Un. em excesso": p.qtdExcesso,
          "Dias parado": p.diasParado,
          "Últ. venda": br(p.ultVenda),
          "Últ. entrada": br(p.ultEntrada),
          "Zerado desde": br(p.zeradoVistoEm),
          Foto: br(p.dataFoto),
        }));
  const wb = XLSX.utils.book_new();
  const aba = ABAS_PRODUTOS.find((a) => a.chave === f.aba)!;
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(linhas), aba.rotulo.slice(0, 31).replace(/[\\/?*[\]:]/g, "-"));
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const nome = `produtos-${f.aba}-${f.filial === null ? "rede" : loja(f.filial)}-${hojeNoBrasil()}.xlsx`;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${nome}"`,
      "Cache-Control": "no-store",
    },
  });
}
