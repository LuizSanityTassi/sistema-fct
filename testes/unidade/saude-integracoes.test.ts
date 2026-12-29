import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { proximaRodada, rodadaPrevista } from "@/lib/integracoes/agenda";
import { avaliarAgente, avaliarRetorno, avaliarRotina, avaliarWhatsapp, diasUteisSem, duracao, encerraIncidente, montarSaude, telaDaIntegracao, type LinhaSaude, type Sinais } from "@/lib/integracoes/saude";
import { ROTINAS, type DefinicaoRotina } from "@/lib/robos/rotinas";

const AGORA = new Date("2026-12-23T13:00:00Z"); // quarta, 10h em São Paulo
const ha = (h: number) => new Date(AGORA.getTime() - h * 3_600_000).toISOString();
const linha = (rotina: string, o: Partial<LinhaSaude> = {}): LinhaSaude => ({
  rotina, ultima_em: ha(0.1), ultima_situacao: "ok", ultimo_resumo: "tudo lido", ultimo_sucesso_em: ha(0.1), falhas_seguidas: 0, rodadas_7d: 5, falhas_7d: 0, ...o,
});
const sinais = (o: Partial<Sinais> = {}): Sinais => ({
  retornos: [], agente: { ativos: 1, ultimo_contato: ha(2), recusados_7d: 0 }, whatsapp: { configurado: false, ultimo_contato: null, conectado: false, parados: 0 },
  dados: {}, ultimas: {}, feriados: ["2026-12-25"], ...o,
});
const def = (r: keyof typeof ROTINAS): DefinicaoRotina => ROTINAS[r];

describe("horários dos robôs", () => {
  it("a agenda de cada robô da Vercel é a mesma do vercel.json", () => {
    const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
    const daVercel: Record<string, string[]> = {};
    // a continuação não é um robô à parte: segue a rodada da conciliação, que registra em nome dela
    for (const c of crons.filter((c) => c.path !== "/api/cron/conciliacao-continua")) (daVercel[c.path.replace("/api/cron/", "")] ??= []).push(c.schedule);
    for (const [r, horarios] of Object.entries(daVercel)) expect([...def(r as keyof typeof ROTINAS).agenda], r).toEqual(horarios);
  });
  it("a conciliação continua depois que a chamada anterior acabou (5 min) e termina antes do envio ao Omie", () => {
    const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
    const minutos = (path: string) => crons.filter((c) => c.path === `/api/cron/${path}`).map((c) => { const [m, ...resto] = c.schedule.split(" "); return { m: m.split(",").map(Number), resto: resto.join(" ") }; });
    const [inicio, segue, envio] = ["conciliacao", "conciliacao-continua", "omie-exatos"].map(minutos);
    expect(segue.map((x) => x.resto)).toEqual(inicio.map((x) => x.resto));
    segue.forEach((s, i) => {
      const todos = [inicio[i].m[0], ...s.m, envio[i].m[0]];
      for (let k = 1; k < todos.length; k++) expect(todos[k] - todos[k - 1]).toBeGreaterThan(5);
    });
  });
  it("calcula a rodada que passou e a próxima, pulando o domingo", () => {
    const sabado = new Date("2026-12-19T20:00:00Z");
    expect(rodadaPrevista(def("conciliacao").agenda, sabado)?.toISOString()).toBe("2026-12-19T12:10:00.000Z");
    expect(proximaRodada(def("conciliacao").agenda, sabado)?.toISOString()).toBe("2026-12-21T12:10:00.000Z");
    expect(proximaRodada(["*/10 0-2,10-23 * * *"], new Date("2026-12-23T02:55:00Z"))?.toISOString()).toBe("2026-12-23T10:00:00.000Z");
  });
  it("horário que não dá para ler é erro, não 'nunca'", () => {
    expect(() => proximaRodada(["toda manhã"], AGORA)).toThrow("não sei ler");
    expect(() => proximaRodada(["x 1 * * *"], AGORA)).toThrow("não sei ler");
  });
});

describe("estado de um robô", () => {
  const avaliar = (r: keyof typeof ROTINAS, l?: Partial<LinhaSaude>, ultima?: Sinais["ultimas"][string], dado: string | null = ha(1)) => avaliarRotina(def(r), l && linha(r, l), ultima, dado, AGORA).estado;

  it("certo e com dado novo: funcionando", () => expect(avaliar("vendas-hoje", {})).toBe("funcionando"));
  it("terminou sem erro, mas o dado não chegou: desatualizado", () => expect(avaliar("vendas-hoje", {}, undefined, ha(30))).toBe("dados_desatualizados"));
  it("sem nenhuma rodada registrada nunca vira 'funcionando' sem prova do dado", () => {
    expect(avaliar("omie-exatos", undefined, undefined, null)).toBe("desconhecida");
    expect(avaliar("caixa-trier", undefined, undefined, ha(400))).toBe("desconhecida");
    expect(avaliar("caixa-trier", undefined, undefined, ha(4))).toBe("funcionando");
  });
  it("a rodada prevista não aconteceu: indisponível", () => expect(avaliar("vendas-hoje", { ultima_em: ha(3), ultimo_sucesso_em: ha(3) })).toBe("indisponivel"));
  it("rodando, erro, parcial, aguardando e desligada", () => {
    expect(avaliar("vendas-hoje", { ultima_situacao: "rodando" })).toBe("processando");
    expect(avaliar("vendas-hoje", { ultima_situacao: "erro" })).toBe("falha");
    expect(avaliar("vendas-hoje", { ultima_situacao: "parcial" })).toBe("execucao_parcial");
    expect(avaliar("conciliacao", { ultima_situacao: "parcial" }, { motivo: "aguardando", registros: null })).toBe("aguardando_dados");
    expect(avaliar("vendas-hoje", { ultima_situacao: "pulada" }, { motivo: "desligada", registros: null })).toBe("desativada");
  });
  it("o histórico do CRM para sozinho quando acaba: não é defeito", () => {
    expect(avaliar("crm-bunker-historico", { ultima_em: ha(48) })).toBe("desativada");
    expect(avaliar("crm-bunker-historico")).toBe("desativada");
  });
});

describe("retorno do banco", () => {
  const retorno = (ultimo: string | null, agora = AGORA) => avaliarRetorno({ nome: "Loja Teste", ultimo, pelo_agente: null, arquivos_30d: 1 }, agora, ["2026-12-25"]);
  it("conta só dia útil inteiro: fim de semana, feriado e o dia de hoje ficam fora", () => {
    expect(diasUteisSem("2026-12-18T19:24:00Z", AGORA)).toBe(2); // segunda e terça
    expect(diasUteisSem("2026-12-18T19:24:00Z", new Date("2026-12-21T13:00:00Z"))).toBe(0);
    expect(diasUteisSem("2026-12-24T13:00:00Z", new Date("2026-12-28T13:00:00Z"), ["2026-12-25"])).toBe(0);
    expect(diasUteisSem("2026-12-24T01:00:00Z", new Date("2026-12-24T13:00:00Z"))).toBe(0); // 22h do dia 23 em São Paulo
  });
  it("um dia é espera, dois é parada, nenhum arquivo é espera", () => {
    expect(retorno("2026-12-23T12:00:00Z").estado).toBe("funcionando");
    expect(retorno("2026-12-21T12:00:00Z").estado).toBe("aguardando_dados");
    expect(retorno("2026-12-18T19:24:00Z").estado).toBe("dados_desatualizados");
    expect(retorno(null).estado).toBe("aguardando_dados");
  });
  it("agente mudo não acusa um culpado que daqui não dá para ver", () => {
    const a = avaliarAgente({ ativos: 1, ultimo_contato: "2026-12-17T12:36:00Z", recusados_7d: 0 }, AGORA, []);
    expect(a.estado).toBe("indisponivel");
    expect(a.motivo).toMatch(/computador, no agente ou no Itaú Mailbox/);
    expect(avaliarAgente({ ativos: 0, ultimo_contato: null, recusados_7d: 0 }, AGORA, []).estado).toBe("desativada");
    expect(avaliarAgente({ ativos: 1, ultimo_contato: ha(1), recusados_7d: 2 }, AGORA, []).estado).toBe("execucao_parcial");
  });
});

it("WhatsApp: desligado, mudo, sem conexão, mensagem parada e certo", () => {
  const w = { configurado: true, ultimo_contato: ha(0.1), conectado: true, parados: 0 };
  expect([{ ...w, configurado: false }, { ...w, ultimo_contato: ha(5) }, { ...w, conectado: false }, { ...w, parados: 1 }, w].map((x) => avaliarWhatsapp(x, AGORA).estado)).toEqual(["desativada", "indisponivel", "indisponivel", "execucao_parcial", "funcionando"]);
});

describe("o que vira incidente", () => {
  const problema = (l: LinhaSaude[], id: string, s: Partial<Sinais> = {}) => montarSaude(l, sinais(s), AGORA).find((i) => i.id === id)!.problema;
  it("robô de poucos em poucos minutos só depois de 3 falhas seguidas; os outros, na primeira", () => {
    const falhou = (r: string, n: number) => [linha(r, { ultima_situacao: "erro", falhas_seguidas: n })];
    expect(problema(falhou("vendas-hoje", 2), "vendas-hoje")).toBe(false);
    expect(problema(falhou("vendas-hoje", 3), "vendas-hoje")).toBe(true);
    expect(problema(falhou("compras-trier", 1), "compras-trier")).toBe(true);
  });
  it("robô que falha sempre vira incidente mesmo quando a conferência o pega no meio de uma rodada", () => {
    const rodando = (n: number) => [linha("crm-bunker-historico", { ultima_situacao: "rodando", ultimo_resumo: null, falhas_seguidas: n })];
    expect(problema(rodando(0), "crm-bunker-historico")).toBe(false);
    expect(problema(rodando(2), "crm-bunker-historico")).toBe(false);
    expect(problema(rodando(3), "crm-bunker-historico")).toBe(true);
  });
  it("sem registro, aguardando ou desligado não abre incidente nem encerra o que já existe por engano", () => {
    expect(montarSaude([], sinais(), AGORA).filter((i) => i.problema)).toEqual([]);
    expect(["funcionando", "desativada"].every((e) => encerraIncidente(e as "funcionando"))).toBe(true);
    for (const e of ["processando", "aguardando_dados", "desconhecida", "falha"] as const) expect(encerraIncidente(e)).toBe(false);
  });
  it("cada empresa tem a própria linha de retorno", () => {
    const r = montarSaude([], sinais({ retornos: [{ nome: "A", ultimo: ha(200), pelo_agente: null, arquivos_30d: 1 }, { nome: "B", ultimo: ha(1), pelo_agente: null, arquivos_30d: 1 }] }), AGORA);
    expect(r.filter((i) => i.empresa).map((i) => [i.id, i.problema])).toEqual([["retorno:a", true], ["retorno:b", false]]);
  });
  it("o link do incidente abre a tela do assunto", () => {
    expect([telaDaIntegracao("retorno:a"), telaDaIntegracao("agente-itau"), telaDaIntegracao("compras-trier")]).toEqual(["/conciliacao/arquivos", "/conciliacao/robos", "/compras/notas"]);
    expect([duracao(ha(0.5), AGORA), duracao(ha(5), AGORA), duracao(ha(72), AGORA)]).toEqual(["30 min", "5 h", "3 dias"]);
  });
});
