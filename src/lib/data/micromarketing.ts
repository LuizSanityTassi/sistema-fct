// Micromarketing: lojas, empresas, visitas e metas. Lê com a sessão de quem abre a tela (o banco filtra as lojas).
// Leitura que falha vira erro: "não marcada", "sem visita" e "não trabalha nessa loja" só quando o banco respondeu.
import { dados, lerTudo } from "@/lib/data/consulta";
import type { Etapa } from "@/lib/micromarketing/regras";
import type { Database } from "@/lib/supabase/types";
import { createClient } from "@/lib/supabase/server";
import { termoDeBusca } from "@/lib/validacao/parametros";

export type EmpresaMkt = Database["public"]["Tables"]["mkt_empresas"]["Row"];
export type VisitaMkt = Database["public"]["Tables"]["mkt_visitas"]["Row"] & { fotoUrl: string | null };
export type LojaPermitida = Database["public"]["Functions"]["mkt_lojas_permitidas"]["Returns"][number];
export type ResumoLoja = Database["public"]["Functions"]["mkt_resumo_lojas"]["Returns"][number];

const BUCKET = "micromarketing";

export async function lojasPermitidas(): Promise<LojaPermitida[]> {
  const supabase = await createClient();
  return (await dados(supabase.rpc("mkt_lojas_permitidas"))) ?? [];
}

export async function resumoLojas(mes: string): Promise<Map<string, ResumoLoja>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mkt_resumo_lojas", { p_mes: mes });
  if (error) throw new Error(`Não consegui ler o micromarketing: ${error.message}`);
  return new Map((data ?? []).map((r) => [r.branch_id, r]));
}

export async function localDaLoja(branchId: string) {
  const supabase = await createClient();
  return dados(supabase.from("mkt_lojas").select("*").eq("branch_id", branchId).maybeSingle());
}

export async function metaDaLoja(branchId: string, mes: string) {
  const supabase = await createClient();
  return dados(supabase.from("mkt_metas").select("visitas, convenios").eq("branch_id", branchId).eq("mes", mes).maybeSingle());
}

export type FiltroEmpresas = { etapa: Etapa | null; busca: string };

/** As empresas da loja (todas: o funil de uma loja cabe na tela), da mais perto para a mais longe. */
export async function empresasDaLoja(branchId: string, f: FiltroEmpresas) {
  const supabase = await createClient();
  // o que foi tirado do texto vale qualquer coisa: "Av. Brasil" acha "Av. Brasil" e "AV BRASIL"
  const trecho = termoDeBusca(f.busca).replace(/ /g, "%");
  return lerTudo((de, ate) => {
    let q = supabase.from("mkt_empresas").select("*").eq("branch_id", branchId);
    if (f.etapa) q = q.eq("etapa", f.etapa);
    if (trecho) q = q.or(`nome.ilike.%${trecho}%,segmento.ilike.%${trecho}%,endereco.ilike.%${trecho}%,contato_nome.ilike.%${trecho}%`);
    return q.order("distancia_m", { ascending: true, nullsFirst: false }).order("nome").order("id").range(de, ate);
  });
}

/** A última visita de cada empresa da loja (para a lista). */
export async function ultimasVisitas(branchId: string) {
  const supabase = await createClient();
  const visitas = await lerTudo((de, ate) =>
    supabase
      .from("mkt_visitas")
      .select("empresa_id, data, resultado, proximo_contato")
      .eq("branch_id", branchId)
      .order("data", { ascending: false })
      .order("criado_em", { ascending: false })
      .order("id")
      .range(de, ate),
  );
  const m = new Map<string, { data: string; resultado: string; proximo: string | null }>();
  for (const v of visitas) if (!m.has(v.empresa_id)) m.set(v.empresa_id, { data: v.data, resultado: v.resultado, proximo: v.proximo_contato });
  return m;
}

/** Uma empresa com as visitas (as fotos com link de 1 hora). */
export async function empresaComVisitas(id: string) {
  const supabase = await createClient();
  const [empresa, visitas] = await Promise.all([
    dados(supabase.from("mkt_empresas").select("*").eq("id", id).maybeSingle()),
    dados(supabase.from("mkt_visitas").select("*").eq("empresa_id", id).order("data", { ascending: false }).order("criado_em", { ascending: false }).limit(200)),
  ]);
  if (!empresa) return null;
  const caminhos = visitas.map((v) => v.foto_path).filter((c): c is string => !!c);
  const urls = new Map<string, string>();
  if (caminhos.length) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(caminhos, 3600);
    if (error) console.error("[micromarketing] fotos das visitas:", error.message); // a visita fica com foto_path e sem fotoUrl: a tela diz que a foto não abriu
    for (const u of data ?? []) if (u.path && u.signedUrl) urls.set(u.path, u.signedUrl);
  }
  return { empresa, visitas: visitas.map((v) => ({ ...v, fotoUrl: v.foto_path ? (urls.get(v.foto_path) ?? null) : null })) as VisitaMkt[] };
}
