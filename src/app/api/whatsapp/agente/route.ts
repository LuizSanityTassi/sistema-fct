// Agente WhatsApp do escritório (Desktop\agente-whatsapp): a cada rodada manda como está (número, conectado, grupos em
// que o número participa e o resultado do que enviou) e recebe o que mandar agora. Sem sessão de usuário: autentica pela
// chave do agente (cabeçalho X-Agente; no banco só o SHA-256) e usa a service_role no servidor.
import { NextResponse } from "next/server";
import { hashToken, mesmoHash, tokenDoPedido } from "@/lib/conciliacao/agentes";
import { dados, mensagemDoErro } from "@/lib/data/consulta";
import { createAdminClient } from "@/lib/supabase/admin";
import { anotarEnvios, pendentesDaFila } from "@/lib/whatsapp/chamados";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (corpo: Record<string, unknown>, status = 200) => NextResponse.json(corpo, { status });

type Pedido = {
  numero?: unknown;
  conectado?: unknown;
  situacao?: unknown;
  grupos?: unknown;
  resultados?: unknown;
};

export async function POST(req: Request) {
  const token = tokenDoPedido(req);
  if (!token) return json({ erro: "Chave do agente ausente ou inválida." }, 401);
  const admin = createAdminClient();
  if (!admin) return json({ erro: "Agente não habilitado neste servidor (falta SUPABASE_SERVICE_ROLE_KEY)." }, 503);
  const hash = hashToken(token);
  const { data: agente, error: semConferir } = await admin.from("wpp_agente").select("token_hash").eq("id", 1).maybeSingle();
  if (semConferir) {
    console.error("[whatsapp] conferir a chave:", mensagemDoErro(semConferir));
    return json({ erro: "O portal não conseguiu conferir a chave agora. O agente tenta de novo sozinho." }, 503);
  }
  if (!agente?.token_hash || !mesmoHash(agente.token_hash, hash)) return json({ erro: "Chave do agente inválida ou trocada." }, 401);

  let p: Pedido;
  try {
    p = (await req.json()) as Pedido;
  } catch {
    return json({ erro: "Mande JSON." }, 400);
  }
  const agora = new Date().toISOString();
  const conectado = p.conectado === true;
  const { error: semContato } = await admin
    .from("wpp_agente")
    .update({
      ultimo_contato: agora,
      conectado,
      numero: typeof p.numero === "string" ? p.numero.replace(/\D/g, "").slice(0, 20) || null : null,
      situacao: typeof p.situacao === "string" ? p.situacao.slice(0, 200) : null,
    })
    .eq("id", 1);
  if (semContato) console.error("[whatsapp] anotar o contato:", mensagemDoErro(semContato));

  // grupos em que o número está (manda de vez em quando): substitui a lista, pondo os novos antes de tirar os antigos
  if (Array.isArray(p.grupos)) {
    const grupos = p.grupos
      .filter((g): g is { jid: string; nome: string } => !!g && typeof g.jid === "string" && /@g\.us$/.test(g.jid) && typeof g.nome === "string")
      .slice(0, 500)
      .map((g) => ({ jid: g.jid, nome: g.nome.slice(0, 120) || g.jid, atualizado_em: agora }));
    try {
      if (grupos.length) await dados(admin.from("wpp_grupos").upsert(grupos).select("jid"));
      await dados(admin.from("wpp_grupos").delete().lt("atualizado_em", agora).select("jid")); // os que não vieram agora
    } catch (e) {
      console.error("[whatsapp] atualizar os grupos:", mensagemDoErro(e)); // a lista antiga continua valendo até a próxima, em 5 minutos
    }
  }

  // sem anotar o que já foi mandado não se entrega mais nada: o agente guarda o resultado e conta de novo na próxima rodada
  try {
    if (Array.isArray(p.resultados)) await anotarEnvios(admin, p.resultados, agora);
    return json({ ok: true, pendentes: conectado ? await pendentesDaFila(admin) : [] });
  } catch (e) {
    console.error("[whatsapp] fila:", mensagemDoErro(e));
    return json({ erro: "O portal não conseguiu ler ou gravar a fila agora. O agente tenta de novo sozinho." }, 500);
  }
}

export function GET() {
  return json({ erro: "Use POST com o cabeçalho X-Agente." }, 405);
}
