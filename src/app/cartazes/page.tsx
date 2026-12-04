// Criador de cartazes e etiquetas (pedido do Luiz em 04/12/2026, item 5 de "faz os 6 em ordem", ideia da NGV): cartaz
// A4, A5 ou A6 e etiqueta de gôndola, com o produto bipado, buscado na base de preços (ou no Trier) ou digitado, no
// visual dos encartes da FCT. Fora do menu do portal (tela cheia) para imprimir limpo. Cada cartaz é conferido contra a
// RDC 96/2008 da ANVISA antes de imprimir (lib/cartazes/regras.ts).
import { Barlow_Condensed } from "next/font/google";
import { exigirAcesso } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { EditorCartazes } from "./editor";

export const metadata = { title: "Cartazes e etiquetas" };
export const dynamic = "force-dynamic";

const barlow = Barlow_Condensed({ variable: "--font-cartaz", subsets: ["latin"], weight: ["600", "700", "800", "900"] });

export default async function CartazesPage() {
  const sessao = await exigirAcesso("/cartazes");
  const supabase = await createClient();
  const { data } = await supabase.rpc("cartaz_base_precos");
  const base = data?.[0] ?? null;
  return (
    <div className={barlow.variable}>
      <EditorCartazes base={{ produtos: Number(base?.produtos ?? 0), atualizadoEm: base?.atualizado_em ?? null }} podeTrier={["admin", "financeiro", "coordenador"].includes(sessao.papel)} />
    </div>
  );
}
