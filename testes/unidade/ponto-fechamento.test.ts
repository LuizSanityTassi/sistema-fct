import { beforeEach, describe, expect, it, vi } from "vitest";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));

import { decidirAjuste, solicitarAjuste } from "@/app/(app)/ponto/ajustes/actions";
import { fecharMes } from "@/app/(app)/ponto/fechamento/actions";
import { removerFeriado, salvarConfigFilial, salvarFeriado } from "@/app/(app)/ponto/jornadas/actions";
import { decidirJustificativa } from "@/app/(app)/ponto/justificativas/actions";
import { apurar, listarEquipe } from "@/lib/data/ponto";
import { fechamentosComCopia, previaDoCongelado } from "@/lib/data/ponto-fechados";
import { apurarPeriodo, limitesMes, type ApuracaoDia, type ContextoFuncionario, type Marcacao, type TipoMarcacao } from "@/lib/ponto/calculo";
import { guardarEspelho, lerEspelhoGuardado } from "@/lib/ponto/espelho-guardado";
import { mesesAlcancados } from "@/lib/ponto/mes-fechado";
import type { Linha } from "../apoio/supabase-falso";
import { entrar, ErroDoBanco, formulario, FUNC, LOJA } from "./ponto-apoio";

const ID = "00000000-0000-4000-8000-0000000000c1";
const OUTRA_LOJA = "00000000-0000-4000-8000-0000000000b2";
const J = "00000000-0000-4000-8000-0000000000d1";
const NOVA_J = "00000000-0000-4000-8000-0000000000d2";
const OUT = limitesMes("2026-10");

const dias = (entrada: string, saida: string) => [1, 2, 3, 4, 5].map((posicao) => ({ posicao, folga: false, entrada, intervalo_inicio: "12:00", intervalo_fim: "13:00", saida }));
const bateu = (id: number, tipo: TipoMarcacao, momento: string): Linha => ({
  id: `m${id}`, nsr: id, employee_id: FUNC, branch_id: LOJA, momento: new Date(`${momento}:00-03:00`).toISOString(), tipo, metodo: "relogio_pin", origem: "registro", anulada: false,
  dispositivo: "Aparelho de teste", ip: "192.0.2.7", latitude: -27.1, longitude: -48.2, anulada_motivo: null,
});
/** Segunda a sexta, das 08:00 às 17:00. Trabalhou certo no dia 5 e uma hora a mais no dia 6; faltou o resto do mês. */
const tabelas = (o: Record<string, Linha[]> = {}): Record<string, Linha[]> => ({
  ponto_jornadas: [{ id: J, nome: "Comercial", descricao: null, tipo: "semanal", branch_id: null, ciclo_dias: null, data_base: null, tolerancia_min: 10, ativo: true, updated_at: "2026-01-01T00:00:00Z" }],
  ponto_jornada_dias: dias("08:00", "17:00").map((d) => ({ jornada_id: J, ...d })),
  ponto_config_filial: [{ branch_id: LOJA, jornada_padrao_id: J, exige_localizacao: false, inicio_controle: "2026-01-01" }],
  ponto_marcacoes: (["05 17:00", "06 18:00"] as const).flatMap((x, i) => {
    const [dia, saida] = x.split(" ");
    return (["entrada 08:00", "intervalo_inicio 12:00", "intervalo_fim 13:00", `saida ${saida}`] as const).map((m, k) => {
      const [tipo, hora] = m.split(" ");
      return bateu(i * 4 + k + 1, tipo as TipoMarcacao, `2026-10-${dia}T${hora}`);
    });
  }),
  ...o,
});
const equipe = () => [{ id: FUNC, nome: "Pessoa de teste", matricula: "10", cargo: null, branch_id: LOJA, department_id: null, status: "ativo", data_admissao: null, data_desligamento: null, filial_codigo: "T01", filial_nome: "Loja de teste", departamento: null }];

function usar(o: Partial<Parameters<typeof entrar>[0]> = {}) {
  const e = entrar({ papel: "rh", tabelas: tabelas(), ...o, rpc: { ponto_equipe: equipe, ...o.rpc } });
  t.banco = e.banco;
  return e;
}
const congelado = { recursos_ligados: () => ["ponto_espelho_congelado"] };
const fechado = (competencia: string, branch_id = LOJA): Linha => ({ id: `f-${competencia}-${branch_id}`, competencia, branch_id, status: "fechado" });

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("cópia do espelho", () => {
  const m = (tipo: TipoMarcacao, momento: string, id = momento): Marcacao => ({ id, momento: new Date(`${momento}:00-03:00`).toISOString(), tipo, metodo: "relogio_pin", origem: "registro", anulada: false, nsr: 1 });
  const ctx: ContextoFuncionario = {
    jornadas: new Map([["j", { id: "j", nome: "Comercial", tipo: "semanal", ciclo_dias: null, data_base: null, tolerancia_min: 10, dias: dias("08:00", "17:00") }]]),
    vinculos: [], jornadaPadraoId: "j", programacao: new Map([["2026-10-24", { data: "2026-10-24", folga: false, entrada: "08:00", intervalo_inicio: null, intervalo_fim: null, saida: "12:00", motivo: "Inventário" }]]),
    feriados: new Map([["2026-10-12", "Feriado de teste"]]),
    ausencias: [{ id: "a", tipo: "atestado", inicio: "2026-10-14", fim: "2026-10-15", observacao: "Texto que só o RH vê" }],
    admissao: "2026-10-02", desligamento: null,
  };
  const marcas = [
    m("entrada", "2026-10-05T08:20"), m("intervalo_inicio", "2026-10-05T12:00"), m("intervalo_fim", "2026-10-05T13:00"), m("saida", "2026-10-05T17:00"),
    m("entrada", "2026-10-06T22:00"), m("saida", "2026-10-07T06:00"),
    m("entrada", "2026-10-08T08:00"),
    m("entrada", "2026-10-12T08:00"), m("saida", "2026-10-12T12:00"),
    { ...m("entrada", "2026-10-13T08:00"), dispositivo: "Aparelho de teste", ip: "192.0.2.7", latitude: -27.1 },
  ];
  const mes = () => apurarPeriodo(ctx, marcas, OUT.de, OUT.ate, { hoje: "2026-12-22" }).dias;
  const irEVoltar = (d: ApuracaoDia[]) => lerEspelhoGuardado(JSON.parse(JSON.stringify(guardarEspelho(d))));

  it("volta igual ao que foi apurado, dia por dia", () => {
    const dias = mes();
    expect(new Set(dias.map((d) => d.situacao)).size).toBeGreaterThan(4); // falta, incompleto, folga, ausência, fora do contrato…
    const campos = ({ id, nsr, momento, tipo, metodo, origem, anulada }: Marcacao) => ({ id, nsr, momento, tipo, metodo, origem, anulada });
    const semTexto = dias.map((d) => ({ ...d, marcacoes: d.marcacoes.map(campos), previsto: { ...d.previsto, ausencia: d.previsto.ausencia && { ...d.previsto.ausencia, observacao: null } } }));
    expect(irEVoltar(dias)).toMatchObject(semTexto);
  });

  it("não leva o texto da ausência, o aparelho, o IP nem o lugar", () => {
    const copia = JSON.stringify(guardarEspelho(mes()));
    for (const fora of ["só o RH vê", "Aparelho", "192.0.2.7", "-27.1"]) expect(copia, fora).not.toContain(fora);
  });

  it("cópia de formato desconhecido é ignorada, e não lida pela metade", () => {
    for (const x of [null, undefined, {}, [], "x", { versao: 2, dias: [] }, { versao: 1 }]) expect(lerEspelhoGuardado(x), JSON.stringify(x)).toBeNull();
  });
});

describe("fechar o mês", () => {
  const fechar = () => fecharMes({}, formulario({ branch_id: LOJA, mes: "2026-10", ciente: "on" }));

  it("guarda o espelho de cada pessoa junto com o saldo", async () => {
    const e = usar({ rpc: { ponto_fechar_mes: () => ID } });
    expect(await fechar()).toEqual({ ok: "Mês fechado: 1 funcionário(s), 1 saldo(s) lançado(s) no banco de horas." });
    const [c] = e.chamadas.filter((x) => x.funcao === "ponto_fechar_mes");
    const [{ employee_id, dados }] = c.valores.p_espelhos as { employee_id: string; dados: unknown }[];
    expect(employee_id).toBe(FUNC);
    const saldo = (lerEspelhoGuardado(dados) ?? []).reduce((s, d) => s + d.saldo, 0);
    expect(c.valores.p_saldos).toEqual([{ employee_id: FUNC, minutos: saldo }]);
  });

  it("antes da migração, fecha como sempre: sem o espelho", async () => {
    const e = usar({ rpc: { ponto_fechar_mes: (a) => ("p_espelhos" in a ? new ErroDoBanco("Could not find the function", "PGRST202") : ID) } });
    expect(await fechar()).toMatchObject({ ok: expect.stringContaining("Mês fechado") });
    expect(e.chamadas.filter((x) => x.funcao === "ponto_fechar_mes").map((x) => Object.keys(x.valores).sort())).toEqual([
      ["p_branch", "p_competencia", "p_espelhos", "p_resumo", "p_saldos"],
      ["p_branch", "p_competencia", "p_resumo", "p_saldos"],
    ]);
  });

  it("recusa do banco não vira segunda tentativa", async () => {
    const e = usar({ rpc: { ponto_fechar_mes: () => new ErroDoBanco("Este mês já está fechado para esta filial.") } });
    expect(await fechar()).toEqual({ erro: "Este mês já está fechado para esta filial." });
    expect(e.funcoes().filter((f) => f === "ponto_fechar_mes")).toHaveLength(1);
  });
});

describe("espelho de mês fechado", () => {
  /** O mês foi fechado com a jornada das 08:00 às 17:00; depois disso a jornada mudou para 09:00 às 17:00. */
  async function depoisDaMudanca(o: Partial<Parameters<typeof entrar>[0]> = {}, opcoes = { comoFechado: true }) {
    usar();
    const [antes] = await apurar(await listarEquipe(), OUT.de, OUT.ate);
    const guardada = { fechamento_id: ID, employee_id: FUNC, competencia: OUT.de, gravado_em: "2026-11-03T12:00:00Z", dados: guardarEspelho(antes.dias) };
    usar({ ...o, tabelas: tabelas({ ponto_jornada_dias: dias("09:00", "17:00").map((d) => ({ jornada_id: J, ...d })), ponto_fechamento_espelhos: [guardada] }) });
    const [depois] = await apurar(await listarEquipe(), OUT.de, OUT.ate, opcoes);
    return { antes, depois };
  }

  it("com o recurso ligado, sai como estava no fechamento", async () => {
    const { antes, depois } = await depoisDaMudanca({ rpc: congelado });
    expect(depois.doFechamento).toBe(true);
    expect(depois.totais).toEqual(antes.totais);
    expect(depois.dias.map((d) => [d.data, d.previsto.minutos, d.saldo])).toEqual(antes.dias.map((d) => [d.data, d.previsto.minutos, d.saldo]));
  });

  const CALCULADO: [string, Parameters<typeof depoisDaMudanca>][] = [
    ["com o recurso desligado", []],
    ["para corrigir ou fechar, mesmo com o recurso ligado", [{ rpc: congelado }, { comoFechado: false }]],
    ["antes da migração", [{ rpc: congelado, semTabelas: ["ponto_fechamento_espelhos"] }]],
  ];
  it.each(CALCULADO)("%s, é calculado na hora", async (_, args) => {
    const { antes, depois } = await depoisDaMudanca(...args);
    expect(depois.doFechamento).toBe(false);
    expect(depois.totais.previsto).toBe(antes.totais.previsto - 22 * 60);
  });

  it("período que junta mês fechado e mês aberto: cada dia do seu jeito", async () => {
    usar();
    const [antes] = await apurar(await listarEquipe(), OUT.de, OUT.ate);
    const guardada = { fechamento_id: ID, employee_id: FUNC, competencia: OUT.de, gravado_em: "2026-11-03T12:00:00Z", dados: guardarEspelho(antes.dias) };
    usar({ rpc: congelado, tabelas: tabelas({ ponto_jornada_dias: dias("09:00", "17:00").map((d) => ({ jornada_id: J, ...d })), ponto_fechamento_espelhos: [guardada] }) });
    const [ap] = await apurar(await listarEquipe(), "2026-10-30", "2026-11-02", { comoFechado: true });
    expect(ap.dias.map((d) => d.previsto.minutos)).toEqual([480, 0, 0, 420]);
    expect(ap.totais.previsto).toBe(900);
  });
});

describe("prévia do espelho congelado", () => {
  const FECH = { id: ID, branch_id: LOJA };
  async function previa(guardar: boolean, mudarJornada: boolean) {
    usar();
    const [antes] = await apurar(await listarEquipe(), OUT.de, OUT.ate);
    const copia = { fechamento_id: ID, employee_id: FUNC, competencia: OUT.de, gravado_em: "2026-11-03T12:00:00Z", dados: guardarEspelho(antes.dias) };
    usar({ tabelas: tabelas({ ...(mudarJornada ? { ponto_jornada_dias: dias("09:00", "17:00").map((d) => ({ jornada_id: J, ...d })) } : {}), ponto_fechamento_espelhos: guardar ? [copia] : [] }) });
    const hoje = await apurar(await listarEquipe(), OUT.de, OUT.ate);
    return { antes, hoje: hoje[0], p: await previaDoCongelado([FECH], hoje), copias: await fechamentosComCopia([ID]) };
  }
  it("a jornada mudou depois do fechamento: mostra o saldo de lá, o de hoje e os dias", async () => {
    const { antes, hoje, p, copias } = await previa(true, true);
    expect(p).toMatchObject({ iguais: 0, semCopia: 0, mudam: [{ id: FUNC, guardado: antes.totais.saldo, hoje: hoje.totais.saldo }] });
    expect(p.mudam[0].guardado).not.toBe(p.mudam[0].hoje);
    expect(p.mudam[0].dias).toHaveLength(22);
    expect(copias.has(ID)).toBe(true);
  });
  it("nada mudou: igual; mês fechado sem cópia não é contado como igual", async () => {
    expect((await previa(true, false)).p).toEqual({ mudam: [], iguais: 1, semCopia: 0 });
    const sem = await previa(false, true);
    expect(sem.p).toEqual({ mudam: [], iguais: 0, semCopia: 1 });
    expect(sem.copias.size).toBe(0);
  });
});

describe("meses fechados que uma mudança alcança", () => {
  const F = [fechado("2026-08-01"), fechado("2026-09-01"), fechado("2026-10-01"), fechado("2026-10-01", OUTRA_LOJA)].map((f) => ({ competencia: String(f.competencia), branch_id: String(f.branch_id) }));
  it.each([
    ["um dia de uma filial", [{ desde: "2026-10-12", ate: "2026-10-12", filial: LOJA }], ["2026-10-01"]],
    ["um dia de mês aberto", [{ desde: "2026-11-02", ate: "2026-11-02" }], []],
    ["dali em diante, em todas as filiais", [{ desde: "2026-09-15" }], ["2026-09-01", "2026-10-01"]],
    ["dali em diante, na outra filial", [{ desde: "2026-08-15", ate: null, filial: OUTRA_LOJA }], ["2026-10-01"]],
    ["dois períodos", [{ desde: "2026-08-31", ate: "2026-08-31" }, { desde: "2026-10-31" }], ["2026-08-01", "2026-10-01"]],
  ])("%s", (_, alcances, esperado) => expect(mesesAlcancados(F, alcances)).toEqual(esperado));
});

describe("feriado e jornada da filial avisam quando alcançam mês fechado", () => {
  const feriado = (o: Linha = {}): Linha => ({ id: ID, data: "2026-10-12", nome: "Feriado de teste", abrangencia: "nacional", branch_id: null, ...o });
  const com = (o: Record<string, Linha[]> = {}, mais: Partial<Parameters<typeof entrar>[0]> = {}) => usar({ ...mais, tabelas: tabelas({ ponto_feriados: [feriado()], ponto_fechamentos: [fechado("2026-10-01")], ...o }) });
  const cadastrar = (data: string, filial?: string) => salvarFeriado({}, formulario({ data, nome: "Aniversário da cidade", abrangencia: filial ? "municipal" : "nacional", ...(filial ? { branch_id: filial } : {}) }));
  const RECALCULA = "Alcança mês já fechado (10/2026). O espelho de mês fechado também é recalculado; o saldo lançado no banco de horas não muda.";

  it("cadastrar e remover", async () => {
    com();
    expect(await cadastrar("2026-10-20")).toEqual({ ok: `Feriado Aniversário da cidade cadastrado. ${RECALCULA}` });
    expect(await cadastrar("2026-11-02")).toEqual({ ok: "Feriado Aniversário da cidade cadastrado." });
    expect(await cadastrar("2026-10-20", OUTRA_LOJA)).toEqual({ ok: "Feriado Aniversário da cidade cadastrado." });
    expect(await removerFeriado(formulario({ id: ID }))).toEqual({ ok: `Feriado Feriado de teste removido. ${RECALCULA}` });
  });

  it("com o espelho congelado, diz o que não muda", async () => {
    com({}, { rpc: congelado });
    expect((await removerFeriado(formulario({ id: ID }))).ok).toContain("O espelho guardado no fechamento não muda");
  });

  it("remover que não removeu nada, ou falhou, não é silêncio", async () => {
    com({ ponto_feriados: [] });
    expect(await removerFeriado(formulario({ id: ID }))).toEqual({ erro: "Este feriado já tinha sido removido. Atualize a página." });
    const e = com({}, { falhar: (c) => (c.operacao === "excluir" ? "tempo esgotado" : undefined) });
    expect(await removerFeriado(formulario({ id: ID }))).toMatchObject({ erro: expect.stringContaining("Não foi possível remover o feriado.") });
    expect(e.gravacoes).toEqual([]);
    usar({ papel: "gerente" });
    expect(await removerFeriado(formulario({ id: ID }))).toEqual({ erro: "Só Administrador e RH removem feriados." });
  });

  it("se não der para conferir os meses fechados, o feriado fica salvo e a pessoa fica sabendo", async () => {
    com({}, { falhar: (c) => (c.tabela === "ponto_fechamentos" ? "tempo esgotado" : undefined) });
    expect(await cadastrar("2026-10-20")).toEqual({ ok: "Feriado Aniversário da cidade cadastrado. Não foi possível conferir se isso alcança mês já fechado." });
  });

  it("trocar a jornada padrão ou o começo do controle da filial", async () => {
    const salvar = (jornada: string, inicio: string) => salvarConfigFilial({}, formulario({ branch_id: LOJA, jornada_padrao_id: jornada, inicio_controle: inicio }));
    com();
    expect(await salvar(NOVA_J, "2026-12-01")).toEqual({ ok: `Configuração da filial salva. ${RECALCULA}` }); // até novembro valia a outra
    com();
    expect(await salvar(J, "2026-01-01")).toEqual({ ok: "Configuração da filial salva." });
    com({ ponto_config_filial: [] });
    expect(await salvar(J, "2026-11-01")).toEqual({ ok: "Configuração da filial salva." });
  });
});

describe("correção que muda mês fechado", () => {
  const recusa = () => new ErroDoBanco("Esta marcação é do turno que começou em 31/10/2026, e o ponto de 10/2026 está fechado: só o administrador muda, informando o motivo.", "P0001", "motivo_fechado");
  const rpc = { ponto_ajuste_direto: recusa, ponto_decidir_ajuste: recusa, ponto_decidir_justificativa: recusa };
  const ACOES: [string, () => Promise<{ erro?: string; erros?: Record<string, string> }>][] = [
    ["ajuste direto", () => solicitarAjuste({}, formulario({ employee_id: FUNC, data: "2026-11-01", acao: "incluir", tipo_marcacao: "saida", horario: "06:00", motivo_tipo: "esqueci_saida", motivo: "Esqueci de marcar" }))],
    ["aprovar pedido", () => decidirAjuste({}, formulario({ id: ID, decisao: "aprovar" }))],
    ["abonar justificativa", () => decidirJustificativa({}, formulario({ id: ID, decisao: "abonar" }))],
  ];

  it.each(ACOES)("%s: o administrador recebe o campo do motivo; o RH, só a explicação", async (_, chamar) => {
    const erro = recusa().message;
    usar({ papel: "admin", rpc });
    expect(await chamar()).toEqual({ erro, erros: { motivo_fechado: "Diga o motivo da exceção." } });
    usar({ papel: "gerente", adminSistema: true, rpc });
    expect((await chamar()).erros).toHaveProperty("motivo_fechado");
    usar({ papel: "rh", rpc });
    expect(await chamar()).toEqual({ erro });
  });

  it("outra recusa não pede o motivo do mês fechado", async () => {
    usar({ papel: "admin", rpc: { ponto_decidir_ajuste: () => new ErroDoBanco("Este pedido já foi decidido.") } });
    expect(await ACOES[1][1]()).toEqual({ erro: "Este pedido já foi decidido." });
  });
});
