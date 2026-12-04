import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { getSessao } from "@/lib/auth/session";
import { lerCobertura } from "@/lib/compras/agenda";
import { obterAgenda, pedidoSugerido } from "@/lib/data/agenda-compras";
import { filiaisClick } from "@/lib/data/click";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { podeAcessar } from "@/lib/nav";

// O pedido sugerido de uma agenda em Excel: uma aba loja × produto (para montar o pedido) e uma com o total por loja.
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const br = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await getSessao();
  if (!podeAcessar(sessao.papel, "/compras/agenda", sessao.telasExtras, sessao.bloqueios)) return NextResponse.json({ erro: "Sem acesso." }, { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ erro: "Agenda inválida." }, { status: 400 });
  const dados = await obterAgenda(id, hojeNoBrasil());
  if (!dados) return NextResponse.json({ erro: "Agenda não encontrada." }, { status: 404 });
  const url = new URL(req.url);
  const dias = lerCobertura(url.searchParams.get("dias") ?? "", dados.calc.cobertura);
  const lojaTxt = url.searchParams.get("loja") ?? "";
  const loja = /^\d{1,3}$/.test(lojaTxt) ? Number(lojaTxt) : null;
  const [itens, filiais] = await Promise.all([pedidoSugerido(dados.agenda.fabricantes, dias, loja), filiaisClick()]);
  const cod = (n: number) => filiais.get(n)?.codigo ?? `F${String(n).padStart(3, "0")}`;

  const linhas = [...itens]
    .sort((a, b) => a.filial - b.filial || a.descricao.localeCompare(b.descricao, "pt-BR"))
    .map((p) => ({
      Loja: cod(p.filial),
      Código: p.cdprod,
      EAN: p.ean ?? "",
      Produto: p.descricao,
      Fabricante: p.fabricante,
      Curva: p.curva,
      Estoque: p.qtd,
      Pendente: p.pendente,
      "Venda 30d (un)": p.demanda_un,
      [`Precisa p/ ${dias} dias`]: p.necessidade,
      Pedir: p.sugerido,
      "Custo un.": p.custo_un,
      "Valor R$": p.valor,
      "Perda por falta R$": p.perda,
      "Últ. entrada": br(p.ult_entrada),
      Foto: br(p.data_foto),
    }));
  const porLoja = new Map<number, { itens: number; un: number; valor: number }>();
  for (const p of itens) {
    const t = porLoja.get(p.filial) ?? { itens: 0, un: 0, valor: 0 };
    t.itens++;
    t.un += p.sugerido;
    t.valor += p.valor;
    porLoja.set(p.filial, t);
  }
  const totais = [...porLoja.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([f, t]) => ({ Loja: cod(f), Nome: filiais.get(f)?.nome ?? "", Itens: t.itens, Unidades: t.un, "Valor R$": Math.round(t.valor * 100) / 100 }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(linhas), "Pedido sugerido");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(totais), "Por loja");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const slug = dados.agenda.nome.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "agenda";
  const nome = `pedido-${slug}${loja !== null ? `-${cod(loja)}` : ""}-${hojeNoBrasil()}.xlsx`;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${nome}"`,
      "Cache-Control": "no-store",
    },
  });
}
