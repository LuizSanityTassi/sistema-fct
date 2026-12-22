import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/lib/roles";

const t = vi.hoisted(() => ({ banco: null as unknown, servico: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.servico }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "192.0.2.7, 10.0.0.1", "user-agent": "Navegador de teste" }) }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
  unstable_rethrow: (e: unknown) => {
    if (e instanceof Error && e.message.startsWith("REDIRECT")) throw e;
  },
}));

import { identificarDigitalNoRelogio, identificarNoRelogio, iniciarLeituraNoRelogio, registrarDigitalNoRelogio, registrarNoRelogio } from "@/app/(app)/ponto/registrar/actions";
import { garantirLeitorNoRelogio } from "@/app/(app)/ponto/relogio/actions";
import { SEM_PERMISSAO } from "@/lib/auth/session";
import { apurarPeriodo, momentoDe, somarDias, hojeLocal, type ContextoFuncionario, type Marcacao, type TipoMarcacao } from "@/lib/ponto/calculo";
import { situacaoAgora } from "@/lib/ponto/situacao";
import { montarRelatorioPonto } from "@/lib/data/ponto-relatorios";
import { entrar, ErroDoBanco, EU, FUNC, LOJA } from "./ponto-apoio";

const ID = "00000000-0000-4000-8000-0000000000c1";
const ASSINATURA = "a".repeat(64);
const PIN = "4826";
const pessoa = (o: object = {}) => ({ id: FUNC, nome: "Pessoa de teste", tem_pin: true, tem_digital: true, qtd_hoje: 0, extra_liberada: false, em_extra: false, ultima: null, ...o });
const gravada = () => ({ id: ID, nsr: 7, momento: "2026-03-10T11:00:00Z", tipo: "entrada", funcionario: "Pessoa de teste" });

/** O banco com e sem a migração que grava pelo servidor. */
const antigas = {
  ponto_relogio_identificar: () => pessoa(),
  ponto_digital_iniciar_filial: () => ({ desafio: ID, nonce: "n", digitais: [] }),
  ponto_digital_identificar: () => pessoa(),
  ponto_registrar: gravada,
  ponto_registrar_digital: gravada,
  ponto_leitor_garantir: () => ({ id: ID }),
};
const comMigracao = { ...antigas, ponto_registrar_servidor: gravada, ponto_registrar_digital_servidor: gravada };

function usar(o: Parameters<typeof entrar>[0], { chaveDeServico = true } = {}) {
  const e = entrar({ rpc: comMigracao, ...o });
  t.banco = e.banco;
  t.servico = chaveDeServico ? e.servico : null;
  return e;
}

const ACOES: { nome: string; chamar: () => Promise<{ ok: boolean }> }[] = [
  { nome: "identificar pela matrícula", chamar: () => identificarNoRelogio(LOJA, "10") },
  { nome: "abrir a leitura da digital", chamar: () => iniciarLeituraNoRelogio(LOJA, ID) },
  { nome: "identificar pela digital", chamar: () => identificarDigitalNoRelogio(ID, FUNC, 2, ASSINATURA) },
  { nome: "registrar pela digital", chamar: () => registrarDigitalNoRelogio(ID, 2, ASSINATURA, null) },
  { nome: "registrar pelo PIN", chamar: () => registrarNoRelogio(FUNC, PIN, null, LOJA) },
  { nome: "ativar o leitor", chamar: () => garantirLeitorNoRelogio(LOJA, null) },
];

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("quem usa as ações do relógio", () => {
  const NAO_OPERAM: [string, Parameters<typeof entrar>[0]][] = [
    ["atendente da loja", { papel: "usuario" }],
    ["TI", { papel: "ti" }],
    ["gerente com o módulo do ponto bloqueado", { papel: "gerente", bloqueios: ["Ponto Eletrônico"] }],
  ];
  it.each(NAO_OPERAM)("%s não usa nenhuma, e nada chega ao banco", async (_, quem) => {
    const e = usar(quem);
    for (const a of ACOES) expect(await a.chamar(), a.nome).toEqual({ ok: false, erro: SEM_PERMISSAO });
    expect(e.funcoes()).toEqual([]);
  });

  const OPERAM: [string, Parameters<typeof entrar>[0]][] = [
    ["login do relógio", { papel: "relogio" }],
    ...(["admin", "rh", "gerente", "coordenador"] as AppRole[]).map((papel): [string, Parameters<typeof entrar>[0]] => [papel, { papel }]),
    ["líder de loja", { papel: "lider_loja" }],
    ["quem teve a tela liberada", { papel: "marketing", telas: ["/ponto/relogio"] }],
  ];
  it.each(OPERAM)("%s usa todas", async (_, quem) => {
    usar(quem);
    for (const a of ACOES) expect(await a.chamar(), a.nome).toMatchObject({ ok: true });
  });

  it("sem conseguir conferir o acesso, diz para tentar de novo em vez de derrubar a tela", async () => {
    const e = usar({ papel: "relogio", falhar: (c) => (c.tabela === "profiles" ? "tempo esgotado" : undefined) });
    for (const a of ACOES) expect(await a.chamar(), a.nome).toEqual({ ok: false, erro: "Não consegui falar com o servidor agora. Tente de novo." });
    expect(e.funcoes()).toEqual([]);
  });
});

describe("a marcação é gravada pelo servidor do portal", () => {
  it("em nome de quem está com o relógio aberto, com o aparelho e o IP que o servidor leu", async () => {
    const e = usar({ papel: "relogio" });
    expect(await registrarNoRelogio(FUNC, PIN, "saida", LOJA)).toMatchObject({ ok: true, nsr: 7 });
    expect(await registrarDigitalNoRelogio(ID, 2, ASSINATURA, null)).toMatchObject({ ok: true });
    const aparelho = { p_usuario: EU, p_dispositivo: "Relógio da filial · Navegador de teste", p_ip: "192.0.2.7" };
    expect(e.chamadas).toEqual([
      { pela: "servico", funcao: "ponto_registrar_servidor", valores: { ...aparelho, p_employee: FUNC, p_tipo: "saida", p_pin: PIN, p_branch: LOJA } },
      { pela: "servico", funcao: "ponto_registrar_digital_servidor", valores: { ...aparelho, p_desafio: ID, p_dedo: 2, p_assinatura: ASSINATURA, p_tipo: null } },
    ]);
  });

  const SEM_SERVIDOR: [string, () => ReturnType<typeof usar>][] = [
    ["sem a migração", () => usar({ papel: "relogio", rpc: antigas })],
    ["sem a chave de serviço", () => usar({ papel: "relogio" }, { chaveDeServico: false })],
    ["com a chave de serviço recusada", () => usar({ papel: "relogio", rpc: { ...comMigracao, ponto_registrar_servidor: () => new ErroDoBanco("Invalid API key", ""), ponto_registrar_digital_servidor: () => new ErroDoBanco("Invalid API key", "") } })],
  ];
  it.each(SEM_SERVIDOR)("%s, o relógio continua registrando pelo próprio login", async (_, preparar) => {
    const e = preparar();
    expect(await registrarNoRelogio(FUNC, PIN, null, LOJA)).toMatchObject({ ok: true });
    expect(await registrarDigitalNoRelogio(ID, 2, ASSINATURA, null)).toMatchObject({ ok: true });
    const pela = e.chamadas.filter((c) => c.pela === "pessoa");
    expect(pela.map((c) => c.funcao)).toEqual(["ponto_registrar", "ponto_registrar_digital"]);
    expect(pela[0].valores).toMatchObject({ p_employee: FUNC, p_metodo: "relogio_pin", p_pin: PIN, p_branch: LOJA, p_ip: "192.0.2.7" });
  });

  it("a recusa do banco é a resposta: não tenta de novo pelo outro caminho", async () => {
    const e = usar({ papel: "relogio", rpc: { ...comMigracao, ponto_registrar_servidor: () => new ErroDoBanco("Marcação repetida: a última foi há menos de 1 minuto.") } });
    expect(await registrarNoRelogio(FUNC, PIN, null, LOJA)).toEqual({ ok: false, erro: "Marcação repetida: a última foi há menos de 1 minuto." });
    expect(e.funcoes()).toEqual(["ponto_registrar_servidor"]);
  });
});

describe("relatório das marcações", () => {
  const marcacao = (o: object = {}) => ({ id: ID, nsr: 7, employee_id: FUNC, branch_id: LOJA, momento: "2026-03-10T11:00:00Z", tipo: "entrada", metodo: "relogio_pin", origem: "registro", dispositivo: "x", ip: "192.0.2.7", anulada: false, ...o });
  const equipe = () => [{ id: FUNC, nome: "Pessoa de teste", matricula: "10", cargo: null, branch_id: LOJA, department_id: null, status: "ativo", data_admissao: null, data_desligamento: null, filial_codigo: "T01", filial_nome: "Loja de teste", departamento: null }];
  const montar = async (o: Partial<Parameters<typeof entrar>[0]>) => {
    usar({ papel: "rh", rpc: { ponto_equipe: equipe }, ...o });
    const { getSessao } = await import("@/lib/auth/session");
    return (await montarRelatorioPonto(await getSessao(), { relatorio: "marcacoes", mes: "2026-03" })).relatorios[0];
  };

  it("diz quem estava com o relógio aberto e quando o aparelho e o IP não foram lidos pelo servidor", async () => {
    const r = await montar({
      tabelas: {
        ponto_marcacoes: [
          marcacao({ sessao_relogio: "relogio", pelo_portal: true }),
          marcacao({ momento: "2026-03-10T15:00:00Z", sessao_relogio: "gestor", pelo_portal: true }),
          marcacao({ momento: "2026-03-10T16:00:00Z", sessao_relogio: "relogio", pelo_portal: false }),
          marcacao({ momento: "2026-03-10T20:00:00Z", sessao_relogio: null, pelo_portal: null }),
        ],
      },
    });
    expect(r.colunas.map((c) => c.chave)).toContain("registro");
    expect(r.linhas.map((l) => l.registro)).toEqual(["Login do relógio", "Relógio aberto por gestor", "Login do relógio · aparelho e IP não conferidos", ""]);
  });

  it("sem a migração, sai como antes, sem a coluna", async () => {
    const r = await montar({ tabelas: { ponto_marcacoes: [marcacao()] }, semColunas: ["pelo_portal", "sessao_relogio"] });
    expect(r.colunas.map((c) => c.chave)).not.toContain("registro");
    expect(r.linhas).toHaveLength(1);
  });
});

describe("o que o relógio mostra da pessoa", () => {
  const ver = async (o: object) => {
    usar({ papel: "relogio", rpc: { ...comMigracao, ponto_relogio_identificar: () => pessoa(o) } });
    const r = await identificarNoRelogio(LOJA, "10");
    if (!r.ok) throw new Error(r.erro);
    return r;
  };

  it("a última marcação diz quando foi ontem", async () => {
    const ontem = somarDias(hojeLocal(), -1);
    expect(await ver({ qtd_hoje: 1, ultima: { tipo: "entrada", momento: momentoDe(ontem, "22:00") } })).toMatchObject({ sugestao: "intervalo_inicio", ultima: "1ª entrada registrada às 22:00 de ontem" });
    expect((await ver({ qtd_hoje: 1, ultima: { tipo: "entrada", momento: momentoDe(hojeLocal(), "00:00") } })).ultima).toBe("1ª entrada registrada às 00:00");
  });

  it("matrícula de duas pessoas: vêm as duas, cada uma com a sugestão dela", async () => {
    const outra = { ...pessoa({ qtd_hoje: 3, nome: "Outra pessoa" }), id: ID };
    const r = await ver({ repetidas: [pessoa(), outra] });
    expect(r.repetidas).toMatchObject([
      { id: FUNC, nome: "Pessoa de teste", sugestao: "entrada" },
      { id: ID, nome: "Outra pessoa", sugestao: "saida" },
    ]);
    expect((await ver({})).repetidas).toBeUndefined();
  });
});

describe("quem está trabalhando depois da meia-noite", () => {
  const jornada = { id: "j", nome: "Noite", tipo: "semanal" as const, ciclo_dias: null, data_base: null, tolerancia_min: 10, dias: [0, 1, 2, 3, 4, 5, 6].map((posicao) => ({ posicao, folga: false, entrada: "22:00", intervalo_inicio: "02:00", intervalo_fim: "03:00", saida: "06:00" })) };
  const ctx = (o: Partial<ContextoFuncionario> = {}): ContextoFuncionario => ({ jornadas: new Map([["j", jornada]]), vinculos: [], jornadaPadraoId: "j", programacao: new Map(), feriados: new Map(), ausencias: [], ...o });
  const m = (tipo: TipoMarcacao, momento: string): Marcacao => ({ id: momento, momento: new Date(momento).toISOString(), tipo, metodo: "relogio_pin", origem: "registro", anulada: false });
  const ver = (marcas: Marcacao[], agora: string, o?: Partial<ContextoFuncionario>) => {
    const quando = new Date(agora);
    const hoje = hojeLocal(quando);
    const { dias, totais } = apurarPeriodo(ctx(o), marcas, somarDias(hoje, -1), hoje, { hoje, agora: quando });
    return { ontem: dias[0], hoje: dias[1], totais, agora: situacaoAgora(dias[1], quando) };
  };

  it("aparece como trabalhando, e o turno de ontem fica em andamento em vez de marcação faltando", () => {
    const r = ver([m("entrada", "2026-03-10T22:03:00-03:00")], "2026-03-11T00:30:00-03:00");
    expect(r.agora).toMatchObject({ codigo: "trabalhando", texto: "Trabalhando desde 22:03 de ontem" });
    expect(r.ontem).toMatchObject({ situacao: "em_andamento", trabalhado: 147 });
    expect(r.totais).toMatchObject({ incompletos: 0, inconsistencias: 0 });
    // o dia de hoje continua sem marcação: a jornada dele só começa às 22:00
    expect(r.hoje.marcacoes).toEqual([]);
  });

  it("no intervalo da madrugada, aparece no intervalo; de folga ou de férias hoje, continua aparecendo no trabalho", () => {
    const marcas = [m("entrada", "2026-03-10T22:00:00-03:00"), m("intervalo_inicio", "2026-03-11T02:00:00-03:00")];
    expect(ver(marcas, "2026-03-11T02:20:00-03:00").agora).toMatchObject({ codigo: "intervalo", texto: "Em intervalo desde 02:00" });
    const ferias = { ausencias: [{ id: "a", tipo: "ferias" as const, inicio: "2026-03-11", fim: "2026-03-30", observacao: null }] };
    expect(ver([m("entrada", "2026-03-10T22:00:00-03:00")], "2026-03-11T01:00:00-03:00", ferias).agora.codigo).toBe("trabalhando");
  });

  it("depois da saída, ou 16 horas depois da entrada, vale o dia de hoje", () => {
    const saiu = [m("entrada", "2026-03-10T22:00:00-03:00"), m("saida", "2026-03-11T06:00:00-03:00")];
    expect(ver(saiu, "2026-03-11T06:30:00-03:00").agora).toMatchObject({ codigo: "vai_entrar" });
    const esqueceu = ver([m("entrada", "2026-03-10T22:00:00-03:00")], "2026-03-11T14:01:00-03:00");
    expect(esqueceu.agora.codigo).toBe("vai_entrar");
    expect(esqueceu.ontem.situacao).toBe("incompleto");
  });

  it("num mês que já acabou, a marcação que falta no último dia continua avisada", () => {
    const agora = new Date("2026-04-01T09:00:00-03:00");
    const { dias, totais } = apurarPeriodo(ctx(), [m("entrada", "2026-03-31T22:00:00-03:00")], "2026-03-31", "2026-03-31", { hoje: hojeLocal(agora), agora });
    expect(dias[0].situacao).toBe("incompleto");
    expect(totais.incompletos).toBe(1);
  });
});
