import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { mensagemDoErro } from "@/lib/data/consulta";
import { createAdminClient } from "@/lib/supabase/admin";

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

/** Compara dois textos em tempo constante (não vaza, pelo tempo de resposta, quantos caracteres bateram). */
export function textosIguais(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Resposta de rota de robô: JSON que ninguém guarda em cache. */
export const responder = (corpo: object, status = 200) => NextResponse.json(corpo, { status, headers: { "Cache-Control": "no-store" } });

/** Menor senha aceita: a do pg_cron tem 64 caracteres. */
const TAMANHO_MINIMO = 32;

/**
 * Porta de entrada das rotas /api/cron, que não têm sessão de usuário. Passa quem manda "Authorization: Bearer <senha>":
 * - a Vercel, com o CRON_SECRET;
 * - com `peloBanco`, também o pg_cron (migração 0105): a senha dele fica no Vault do Supabase e sistema_config
 *   'vendas_hoje_token' guarda só o hash.
 * Uso: `const { admin, recusa } = await entrarRobo(req, { peloBanco: true }); if (recusa) return recusa;`
 */
export async function entrarRobo(req: Request, { peloBanco = false } = {}): Promise<{ admin: Admin; recusa: null } | { admin: null; recusa: NextResponse }> {
  const recusar = (erro: string, status: number) => ({ admin: null, recusa: responder({ erro }, status) });
  const segredo = process.env.CRON_SECRET;
  if (!segredo && !peloBanco) return recusar("CRON_SECRET não configurado no servidor.", 503);

  const senha = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
  const daVercel = !!segredo && textosIguais(senha, segredo);
  if (!daVercel && (!peloBanco || senha.length < TAMANHO_MINIMO)) return recusar("Não autorizado.", 401);

  const admin = createAdminClient();
  if (!admin) return recusar("SUPABASE_SERVICE_ROLE_KEY não configurada no servidor.", 503);
  if (daVercel) return { admin, recusa: null };

  const { data, error } = await admin.from("sistema_config").select("valor").eq("chave", "vendas_hoje_token").maybeSingle();
  if (error) {
    console.error("[cron] não consegui conferir a senha:", mensagemDoErro(error));
    return recusar("Não consegui conferir a senha agora.", 503);
  }
  const hash = (data?.valor as { hash?: string } | null)?.hash;
  if (!hash || !textosIguais(createHash("sha256").update(senha).digest("hex"), hash)) return recusar("Não autorizado.", 401);
  return { admin, recusa: null };
}
