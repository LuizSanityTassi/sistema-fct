import { after } from "next/server";
import { mensagemDoErro } from "@/lib/data/consulta";
import { credenciaisTrierServico, motivoSemTrier } from "@/lib/integracoes/segredos";
import { comRegistro, type ResultadoRodada } from "@/lib/robos/execucao";
import { entrarRobo, responder } from "@/lib/seguranca/cron";
import { coletarVendas, lerReceitasGuardadas, pedidosDeHoje, receitaPendente } from "@/lib/vendas/coleta";
import { coletarHorario, lerHorarioGuardados, pedidosHorario } from "@/lib/vendas/horario";

// Robô das vendas de HOJE (a cada 10 minutos, das 7h às 23h50): quem chama é o banco (pg_cron + pg_net, migração 0105),
// porque o cron da Vercel no plano Hobby roda só uma vez por dia. Senha: "Authorization: Bearer <token>", em que o
// token fica no Vault do Supabase e sistema_config 'vendas_hoje_token' guarda só o hash (o CRON_SECRET também vale).
// Responde na hora e busca depois (after), para o pg_net não ficar esperando.
export const maxDuration = 300;
const ROTINA = "vendas-hoje";

type Admin = Parameters<typeof coletarVendas>[0];
type Credenciais = Parameters<typeof coletarVendas>[1];

async function rodar(admin: Admin, cred: Credenciais): Promise<ResultadoRodada> {
  const agora = new Date();
  /** O que não deu certo fora do dia de hoje: não para o resto, mas a rodada fica como parcial. */
  const problemas: string[] = [];
  /** Valor da DRE que não era do Trier e foi trocado: não é falha, mas alguém precisa ver. */
  const trocas: string[] = [];
  const tentar = async <T>(oque: string, fazer: () => Promise<T>): Promise<T | null> => {
    try {
      return await fazer();
    } catch (e) {
      problemas.push(`${oque}: ${mensagemDoErro(e)}`);
      return null;
    }
  };

  // receita do mês que fechou (DRE) ainda não guardada: vai antes, com no máximo 2 minutos; o dia de hoje vem depois
  // com o tempo que sobrar (e na rodada seguinte, se não couber). Erro na receita não para o dia de hoje.
  let prazo = 240_000;
  const receita = await tentar("receita da DRE", async () => {
    // receita já guardada mas ainda não lida (leitor novo ou erro de leitura): lê de novo o Excel guardado
    const relidas = await lerReceitasGuardadas(admin, agora);
    problemas.push(...relidas.erros);
    trocas.push(...relidas.avisos);
    const pedidos = await receitaPendente(admin, agora);
    if (!pedidos.length) return { relidas: relidas.lidas, buscadas: 0 };
    const r = await coletarVendas(admin, cred, pedidos, null, 120_000);
    prazo = Math.max(60_000, prazo - r.ms);
    problemas.push(...r.erros.map((e) => `${e.relatorio} ${e.de}: ${e.erro}`));
    trocas.push(...r.avisos);
    return { relidas: relidas.lidas, buscadas: r.ok + r.vazios };
  });

  const pedidos = await pedidosDeHoje(admin, agora);
  // leituras parciais de dias que já passaram: os números ficaram nas tabelas e a madrugada busca o dia inteiro
  const { error: sobraram } = await admin.from("vendas_coletas").delete().eq("parcial", true).lt("ate", pedidos[0].ate);
  if (sobraram) console.error("[cron vendas-hoje] não consegui apagar as leituras parciais antigas:", mensagemDoErro(sobraram)); // sai na próxima rodada
  const hoje = await coletarVendas(admin, cred, pedidos, null, prazo, true);
  const vieram = hoje.ok + hoje.vazios;

  // venda por horário (Rel_0212): uma filial por vez, com o tempo que sobrou da rodada; o resto fica para a próxima
  const sobra = prazo - hoje.ms - 10_000;
  const horario =
    sobra > 40_000
      ? await tentar("venda por horário", async () => {
          // Excel já guardado e ainda não lido (leitor novo ou erro de leitura): lê antes de buscar mais
          const inicio = Date.now();
          const relidas = await lerHorarioGuardados(admin, 60);
          const resta = sobra - (Date.now() - inicio);
          const ph = resta > 40_000 ? await pedidosHorario(admin, agora) : [];
          const h = ph.length ? await coletarHorario(admin, cred, ph, resta, agora) : { ok: 0, vazios: 0, erros: [], faltam: 0, ms: 0 };
          // uma filial que falha é buscada de novo na rodada seguinte; nenhuma ter vindo é problema da rotina
          if (h.erros.length && !h.ok && !h.vazios) problemas.push(`venda por horário: nenhuma filial veio (${h.erros[0]})`);
          return { relidas: relidas.lidas, ok: h.ok, vazios: h.vazios, faltam: h.faltam, ms: h.ms, erros: [...relidas.erros, ...h.erros].slice(0, 5) };
        })
      : null;

  const erros = hoje.erros.map((e) => `${e.relatorio}: ${e.erro}`);
  const falhas = [...erros, ...problemas];
  return {
    situacao: !vieram ? "erro" : falhas.length || hoje.restantes.length ? "parcial" : "ok",
    resumo: `${vieram} de ${pedidos.length} relatório(s) de hoje${hoje.restantes.length ? ` (o tempo acabou em ${hoje.restantes.length})` : ""}${falhas.length ? `. Não deu certo: ${falhas.slice(0, 2).join("; ")}${falhas.length > 2 ? ` e mais ${falhas.length - 2}` : ""}` : ""}.${trocas.map((x) => ` ${x}`).join("")}`,
    detalhes: { ok: hoje.ok, vazios: hoje.vazios, faltam: hoje.restantes.length, ms: hoje.ms, falhas: falhas.slice(0, 10), trocas, receita, horario },
  };
}

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req, { peloBanco: true });
  if (recusa) return recusa;

  const cred = await credenciaisTrierServico(admin);
  if (cred.erro || !cred.usuario || !cred.senha) {
    const motivo = motivoSemTrier(cred);
    await comRegistro(admin, ROTINA, async () => ({ situacao: cred.erro ? ("erro" as const) : ("pulada" as const), resumo: motivo, motivo: cred.erro ? undefined : ("desligada" as const) }));
    if (cred.erro) console.error("[cron vendas-hoje]", cred.erro);
    return cred.erro ? responder({ erro: motivo }, 503) : responder({ pulado: motivo });
  }

  after(() => comRegistro(admin, ROTINA, () => rodar(admin, cred)).catch(() => {})); // o erro já ficou registrado
  return responder({ aceito: true }, 202);
}
