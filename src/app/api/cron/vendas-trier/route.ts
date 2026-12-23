import { mensagemDoErro } from "@/lib/data/consulta";
import { credenciaisTrierServico, motivoSemTrier } from "@/lib/integracoes/segredos";
import { comRegistro, type ResultadoRodada } from "@/lib/robos/execucao";
import { entrarRobo, responder } from "@/lib/seguranca/cron";
import { diasAtras } from "@/lib/validacao/datas";
import { coletarVendas, DIAS_CONFERIDOS, diasDivergentes, lerOQueFicou, pedidosDoRoboVendas } from "@/lib/vendas/coleta";

// Robô diário das vendas (vercel.json → crons, de madrugada): busca no Trier os relatórios de vendas de ontem e o histórico
// (todas as filiais) e os dias da última semana que ficaram sem leitura. Só a Vercel chama: ela manda
// "Authorization: Bearer <CRON_SECRET>".
export const maxDuration = 300;
/** Ler o que ficou, buscar e limpar cabem nos 5 minutos da função. */
const PRAZO_MS = 250_000;

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  const executar = async (): Promise<ResultadoRodada & { corpo: object }> => {
    const comeco = Date.now();
    const cred = await credenciaisTrierServico(admin);
    if (cred.erro) throw new Error(cred.erro);
    if (!cred.usuario || !cred.senha) return { situacao: "pulada", resumo: motivoSemTrier(cred), motivo: "desligada", corpo: { pulado: motivoSemTrier(cred) } };

    const relidas = await lerOQueFicou(admin, 60_000);
    // dias que não batem com a venda por horário entram no começo da lista (pedidosDoRoboVendas); aqui só fica no log
    const divergentes = await diasDivergentes(admin).catch(() => ({ dias: [] }));
    if (divergentes.dias.length) console.log("[cron vendas-trier] relendo dias diferentes da venda por horário", JSON.stringify(divergentes.dias.map((d) => `${d.data}: ${d.detalhe}`)));
    const pedidos = await pedidosDoRoboVendas(admin);
    if (!pedidos.length) {
      const nada = "Nada para buscar: os últimos dias já foram lidos.";
      return { situacao: "ok", resumo: nada, detalhes: { relidas: relidas.lidas }, corpo: { pulado: nada } };
    }
    const r = await coletarVendas(admin, cred, pedidos, null, PRAZO_MS - (Date.now() - comeco));
    // o Excel já lido fica 40 dias (para ler de novo se o leitor mudar); depois sai, os números ficam
    const corte = diasAtras(40);
    for (const { error } of await Promise.all([
      admin.from("vendas_coletas").update({ arquivo_b64: null }).lt("ate", corte).not("lido_em", "is", null).not("arquivo_b64", "is", null),
      admin.from("vendas_hora_coletas").update({ arquivo_b64: null }).lt("data", corte).not("lido_em", "is", null).not("arquivo_b64", "is", null),
    ]))
      if (error) console.error("[cron vendas-trier] não consegui apagar os Excel antigos:", mensagemDoErro(error)); // sai na próxima madrugada

    const vieram = r.ok + r.vazios;
    const trocas = [...relidas.avisos, ...r.avisos]; // valor da DRE que não era do Trier e foi trocado
    // o que falta do histórico é normal (vai aos poucos); dia da última semana sem buscar, não
    const recentes = r.restantes.filter((p) => p.ate >= diasAtras(DIAS_CONFERIDOS)).length;
    const primeirosErros = r.erros.slice(0, 5).map((e) => `${e.relatorio} ${e.de}: ${e.erro}`);
    const numeros = { pedidos: pedidos.length, ok: r.ok, vazios: r.vazios, erros: r.erros.length, faltam: r.restantes.length, ms: r.ms, primeirosErros };
    return {
      situacao: !vieram ? "erro" : r.erros.length || recentes ? "parcial" : "ok",
      resumo: `${r.ok} relatório(s) lido(s)${r.vazios ? `, ${r.vazios} sem movimento` : ""}${recentes ? `; faltaram ${recentes} da última semana` : ""}${r.erros.length ? `; ${r.erros.length} com erro (${primeirosErros[0]})` : ""}.${trocas.map((x) => ` ${x}`).join("")}`,
      detalhes: { ...numeros, trocas, relidas: relidas.lidas, ainda_sem_ler: relidas.erros.slice(0, 5) },
      registros: { processados: r.ok, erros: r.erros.length },
      corpo: numeros,
    };
  };

  try {
    return responder((await comRegistro(admin, "vendas-trier", executar)).corpo);
  } catch (e) {
    return responder({ erro: mensagemDoErro(e) }, 500);
  }
}
