import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessao } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

// Avisos do sino. O banco só deixa ler e mexer nos da própria pessoa.

/** Avisos ainda não lidos (consulta leve, usada pelo sino a cada poucos segundos para tocar o som de aviso novo). */
export async function GET() {
  await getSessao();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("avisos")
    .select("id, severidade, titulo, detalhe, href, created_at")
    .is("lida_em", null)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    console.error("[avisos]", error.message);
    return NextResponse.json({ erro: "Não consegui ler os avisos." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json({ avisos: data }, { headers: { "Cache-Control": "no-store" } });
}

// Marca como lidos: os avisos indicados ou, com `todos`, todos os ainda não lidos da pessoa.
const PEDIDO = z.union([z.object({ ids: z.array(z.uuid()).min(1).max(50) }), z.object({ todos: z.literal(true) })]);

export async function POST(req: Request) {
  const sessao = await getSessao();
  const pedido = PEDIDO.safeParse(await req.json().catch(() => null));
  if (!pedido.success) return NextResponse.json({ erro: "Pedido inválido." }, { status: 400 });
  const supabase = await createClient();
  let consulta = supabase.from("avisos").update({ lida_em: new Date().toISOString() }).eq("user_id", sessao.id).is("lida_em", null);
  if ("ids" in pedido.data) consulta = consulta.in("id", pedido.data.ids);
  const { error } = await consulta;
  if (error) {
    console.error("[avisos]", error.message);
    return NextResponse.json({ erro: "Não consegui marcar como lido." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
