import { NextResponse } from "next/server";
import { getSessao } from "@/lib/auth/session";
import { carregarPendencias } from "@/lib/data/pendencias";
import { createClient } from "@/lib/supabase/server";

/** Avisos da pessoa ainda não lidos. null = não deu para ler: as pendências continuam aparecendo e o sino diz que faltaram os avisos. */
async function avisosNaoLidos() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("avisos").select("id, severidade, titulo, detalhe, href, created_at").is("lida_em", null).order("created_at", { ascending: false }).limit(20);
  if (error) console.error("[avisos]", error.message);
  return error ? null : (data ?? []);
}

// Sino do cabeçalho: os avisos da pessoa, quantas pendências ela tem e as mais graves (mesma regra da central de pendências).
export async function GET() {
  const sessao = await getSessao();
  const avisos = await avisosNaoLidos();
  try {
    const { itens, estado, falhas } = await carregarPendencias(sessao);
    return NextResponse.json(
      {
        estado,
        falhas,
        total: itens.length,
        criticas: itens.filter((p) => p.severidade === "critico").length,
        itens: itens.slice(0, 6).map(({ id, severidade, area, titulo, href }) => ({ id, severidade, area, titulo, href })),
        avisos,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    console.error("[pendencias]", e instanceof Error ? e.message : e);
    return NextResponse.json({ estado: "erro", falhas: [], total: 0, criticas: 0, itens: [], avisos }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
