import "server-only";
import { FUNCAO_NAO_EXISTE, mensagemDoErro } from "@/lib/data/consulta";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/types";
import type { Rotina } from "./rotinas";

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

/**
 * Como a rodada terminou. "ok" só quando tudo o que havia para fazer foi feito; "parcial" quando uma parte falhou ou o tempo
 * acabou; "pulada" quando não havia o que fazer ou o robô está desligado.
 * `resumo`: uma frase para quem não é da TI ("312 notas de 4 dias"). Sem nome de pessoa, documento ou senha.
 */
export type ResultadoRodada = {
  situacao: "ok" | "parcial" | "erro" | "pulada";
  resumo: string;
  detalhes?: Record<string, Json | undefined>;
  /** Por que não fez o trabalho: "desligada" (falta senha ou alguém desligou) ou "aguardando" (o dado de fora não chegou). */
  motivo?: MotivoRodada;
  registros?: { processados: number; erros: number };
};
export type MotivoRodada = "desligada" | "aguardando";

async function abrir(admin: Admin, rotina: Rotina): Promise<string | null> {
  const { data, error } = await admin.rpc("robo_execucao_abrir", { p_rotina: rotina });
  if (!error) return data;
  if (error.code !== FUNCAO_NAO_EXISTE) console.error(`[robo ${rotina}] não consegui registrar o começo:`, mensagemDoErro(error)); // antes da migração 0238 não há onde registrar
  return null;
}

async function fechar(admin: Admin, rotina: Rotina, id: string | null, r: ResultadoRodada) {
  const detalhes = { ...r.detalhes, ...(r.motivo && { motivo: r.motivo }), ...(r.registros && { registros: r.registros }) };
  const linha = { rotina, situacao: r.situacao, resumo: r.resumo.slice(0, 500), detalhes: detalhes as Json };
  console[r.situacao === "erro" ? "error" : "log"](`[robo ${rotina}]`, JSON.stringify({ situacao: linha.situacao, resumo: linha.resumo, ...detalhes }));
  if (!id) return;
  const { error } = await admin.from("robo_execucoes").update({ situacao: linha.situacao, resumo: linha.resumo, detalhes: linha.detalhes, terminada_em: new Date().toISOString() }).eq("id", id);
  if (error) console.error(`[robo ${rotina}] não consegui registrar o fim:`, mensagemDoErro(error));
}

/**
 * Roda uma rotina deixando registro do começo e do fim. Erro lançado fica registrado como "erro" e segue para quem chamou. Falha ao
 * registrar nunca para o robô.
 */
export async function comRegistro<T extends ResultadoRodada>(admin: Admin, rotina: Rotina, executar: () => Promise<T>): Promise<T> {
  const id = await abrir(admin, rotina);
  try {
    const r = await executar();
    await fechar(admin, rotina, id, r);
    return r;
  } catch (e) {
    await fechar(admin, rotina, id, { situacao: "erro", resumo: mensagemDoErro(e) || "Erro sem descrição" });
    throw e;
  }
}
