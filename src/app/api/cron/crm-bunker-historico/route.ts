import { after } from "next/server";
import { importarDiaBunker, PRAZO_BUSCA_MS, type ResultadoDiaBunker } from "@/lib/crm/bunker-api";
import { dados, mensagemDoErro } from "@/lib/data/consulta";
import { chaveBunkerServico } from "@/lib/integracoes/segredos";
import { comRegistro, type ResultadoRodada } from "@/lib/robos/execucao";
import { entrarRobo, responder } from "@/lib/seguranca/cron";
import type { Json } from "@/lib/supabase/types";
import { ehData, somarDias } from "@/lib/validacao/datas";

// Histórico do CRM pela API do Bunker (resumo + cesta com os itens), de trás para frente, até 4 dias por chamada. Quem chama é o
// banco (pg_cron + pg_net, migração 0208) a cada 5 minutos enquanto sistema_config 'crm_cesta_historico' estiver ligado:
// {"ligado": true, "proximo": "2026-12-02", "ate": "2026-10-01"}.
// A tentativa é contada antes de buscar o dia, e a fila anda: se a função cair no meio, a rodada seguinte segue do dia de trás.
// Dia que não deu certo (ou veio incompleto) volta depois que a fila acabar; na 3ª vez vai para "erros". Sem mais dia, desliga sozinho.
// Senha: a mesma do robô de vendas de hoje (Vault 'vendas_hoje_token', só o hash em sistema_config) ou o CRON_SECRET.
// Responde na hora e busca depois (after), para o pg_net não ficar esperando.
export const maxDuration = 300;
const ROTINA = "crm-bunker-historico";
const CHAVE = "crm_cesta_historico";
const DIAS_POR_CHAMADA = 4;
const TENTATIVAS = 3;
/** Outra chamada começou há menos que isso: esta não faz nada. Menor que os 300 s da função para a rodada que caiu não prender a seguinte. */
const EM_ANDAMENTO_MS = 270_000;

type Admin = NonNullable<Awaited<ReturnType<typeof entrarRobo>>["admin"]>;
type Config = {
  ligado?: boolean;
  proximo?: string;
  ate?: string;
  em_andamento?: string | null;
  feitos?: number;
  erros?: string[];
  /** Dias já começados que ainda não deram certo → quantas vezes. */
  tentativas?: Record<string, number>;
};
const br = (d: string) => d.split("-").reverse().join("/");

async function lerConfig(admin: Admin) {
  const linha = await dados(admin.from("sistema_config").select("valor, atualizado_em").eq("chave", CHAVE).maybeSingle());
  return linha && { cfg: (linha.valor ?? {}) as Config, versao: linha.atualizado_em };
}

/**
 * Muda o andamento por cima do que está no banco agora ("ate" ou o desligar mudados durante a rodada valem) e só grava se ninguém
 * gravou no meio; senão, lê de novo. `mudanca` devolve null quando não é para mudar nada.
 */
async function mudar(admin: Admin, mudanca: (c: Config) => Partial<Config> | null): Promise<Config | null> {
  for (let i = 0; i < 5; i++) {
    const lida = await lerConfig(admin);
    const novo = lida && mudanca(lida.cfg);
    if (!novo) return null;
    const valor = { ...lida.cfg, ...novo };
    const versao = new Date(Math.max(Date.now(), Date.parse(lida.versao) + 1)).toISOString();
    const gravadas = await dados(admin.from("sistema_config").update({ valor: valor as Json, atualizado_em: versao }).eq("chave", CHAVE).eq("atualizado_em", lida.versao).select("chave"));
    if (gravadas.length) return valor;
  }
  throw new Error("Não consegui gravar o andamento do histórico: outra gravação entrou na frente.");
}

const impedimento = (c: Config | undefined) =>
  !c?.ligado || !ehData(c.proximo) || !ehData(c.ate) ? "histórico desligado" : c.em_andamento && Date.now() - Date.parse(c.em_andamento) < EM_ANDAMENTO_MS ? "outra rodada em andamento" : null;

/** O dia da vez: a fila, de trás para frente; depois dela, os que não deram certo, começando pelo menos tentado. */
function proximoDia(c: Config): string | null {
  if (c.proximo! >= c.ate!) return c.proximo!;
  const faltam = Object.entries(c.tentativas ?? {}).sort(([d1, n1], [d2, n2]) => n1 - n2 || (d1 < d2 ? 1 : -1));
  return faltam[0]?.[0] ?? null;
}

const anotarErro = (c: Config, ...mensagens: string[]) => [...(c.erros ?? []), ...mensagens].slice(-30);

/** Pega a vez. Dia começado pela última vez e que não voltou (a função caiu) sai da lista e fica em "erros". */
function pegarVez(c: Config): Partial<Config> {
  const tentativas = { ...c.tentativas };
  const esgotados = Object.keys(tentativas).filter((d) => tentativas[d] >= TENTATIVAS);
  for (const d of esgotados) delete tentativas[d];
  return { em_andamento: new Date().toISOString(), tentativas, erros: anotarErro(c, ...esgotados.map((d) => `${br(d)}: não terminou no tempo em ${TENTATIVAS} tentativas.`)) };
}

const comecar = (c: Config, dia: string): Partial<Config> => ({
  proximo: c.proximo === dia ? somarDias(dia, -1) : c.proximo,
  tentativas: { ...c.tentativas, [dia]: (c.tentativas?.[dia] ?? 0) + 1 },
});

function terminar(c: Config, dia: string, r: ResultadoDiaBunker): Partial<Config> {
  const tentativas = { ...c.tentativas };
  const certo = r.ok && !r.incompleto;
  const desiste = !certo && (tentativas[dia] ?? 0) >= TENTATIVAS;
  if (certo || desiste) delete tentativas[dia];
  return { tentativas, feitos: (c.feitos ?? 0) + (certo ? 1 : 0), erros: desiste ? anotarErro(c, r.mensagem) : c.erros };
}

async function rodar(admin: Admin, chave: string, inicial: Config, comeco: number): Promise<ResultadoRodada> {
  const certos: string[] = [];
  let problema: ResultadoDiaBunker | null = null;
  let cfg: Config | null = inicial;
  let maisLongo = 0;
  try {
    for (let i = 0; i < DIAS_POR_CHAMADA && !problema && cfg?.ligado; i++) {
      const dia = proximoDia(cfg);
      const inicio = Date.now();
      // o primeiro tem o prazo todo; os outros só começam se couber mais um tão demorado quanto o pior desta rodada
      if (!dia || (i > 0 && inicio + maisLongo > comeco + PRAZO_BUSCA_MS)) break;
      await mudar(admin, (c) => comecar(c, dia));
      const r = await importarDiaBunker(admin, chave, dia, "Histórico do Bunker", comeco + PRAZO_BUSCA_MS);
      cfg = await mudar(admin, (c) => terminar(c, dia, r));
      maisLongo = Math.max(maisLongo, Date.now() - inicio);
      if (r.ok && !r.incompleto) certos.push(dia);
      else problema = r; // o Bunker pode estar fora do ar: os outros dias ficam para a próxima rodada
    }
  } finally {
    await mudar(admin, (c) => ({ em_andamento: null, ligado: !!c.ligado && proximoDia(c) !== null })).catch((e: unknown) => console.error(`[cron ${ROTINA}] não consegui largar a vez:`, mensagemDoErro(e)));
  }
  const falta = cfg && proximoDia(cfg);
  return {
    situacao: problema ? (certos.length || problema.ok ? "parcial" : "erro") : certos.length ? "ok" : "pulada",
    resumo: [certos.length ? `Dias completos: ${certos.map(br).join(", ")}.` : "Nenhum dia completo.", problema?.mensagem, falta ? `Próximo: ${br(falta)}.` : "Não falta mais nenhum dia."].filter(Boolean).join(" "),
    detalhes: { certos, faltam: Object.keys(cfg?.tentativas ?? {}), erros: cfg?.erros?.length ?? 0, ms: Date.now() - comeco },
  };
}

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req, { peloBanco: true });
  if (recusa) return recusa;

  const comeco = Date.now();
  let chave: string | null;
  try {
    const motivo = impedimento((await lerConfig(admin))?.cfg);
    if (motivo) return responder({ pulado: motivo });
    chave = await chaveBunkerServico(admin);
  } catch (e) {
    const { resumo } = await comRegistro(admin, ROTINA, async () => ({ situacao: "erro" as const, resumo: mensagemDoErro(e) }));
    return responder({ erro: resumo }, 503);
  }
  if (!chave) {
    const { resumo } = await comRegistro(admin, ROTINA, async () => ({ situacao: "pulada" as const, resumo: "Chave do Bunker não cadastrada.", motivo: "desligada" as const }));
    return responder({ pulado: resumo });
  }
  const cfg = await mudar(admin, (c) => (impedimento(c) ? null : pegarVez(c)));
  if (!cfg) return responder({ pulado: "outra rodada em andamento" });

  const senha = chave;
  after(() => comRegistro(admin, ROTINA, () => rodar(admin, senha, cfg, comeco)).catch(() => {})); // o erro já ficou registrado
  return responder({ aceito: true, proximo: cfg.proximo }, 202);
}
