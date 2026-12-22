import { beforeEach, describe, expect, it, vi } from "vitest";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));

import { ajustarDia, publicarSimulacao, reanalisarSimulacao } from "@/app/(app)/escalas/actions";
import { DIAS, gerarOpcoes, type AjusteTurno, type Colaborador, type ConfigFilial, type PessoaEscala } from "@/lib/escalas/motor";
import type { Linha } from "../apoio/supabase-falso";
import { entrar, ErroDoBanco, formulario, LOJA } from "./ponto-apoio";

const NOVA = "00000000-0000-4000-8000-0000000000e1";
const OFICIAL = "00000000-0000-4000-8000-0000000000e2";
const LOTE = "00000000-0000-4000-8000-0000000000e9";
const ANA = "00000000-0000-4000-8000-0000000000a1";
const BIA = "00000000-0000-4000-8000-0000000000a2";
const ANTES = "2027-01-02T12:00:00.123456+00:00";
const DEPOIS = "2027-01-02T12:00:05.654321+00:00";

const config: ConfigFilial = {
  branchId: LOJA, codigo: "T01", nome: "Loja de teste", minimos: {}, acordoJornadaEstendida: false, folgasPermitidas: [2, 3, 4],
  horarios: Object.fromEntries(DIAS.map((d) => [d, { abre: "08:00", fecha: "18:00" }])) as ConfigFilial["horarios"],
};
const pessoa = (id: string, nome: string): Colaborador => ({ id, nome, funcao: "atendente", situacao: "ativo", horasDia: 8, intervaloMin: 60 });

/** Opção de escala da loja. `fim` curto não tem semana inteira de segunda a domingo. */
function opcao(o: Linha = {}, fim = "2027-01-31"): Linha {
  const [e] = gerarOpcoes(config, [pessoa(ANA, "Ana de Teste"), pessoa(BIA, "Bia de Teste")], { ano: 2027, mes: 1, opcoes: 1, inicio: "2027-01-02", fim });
  return {
    id: NOVA, lote: LOTE, branch_id: LOJA, opcao: 1, ano: 2027, mes: 1, inicio: "2027-01-02", fim, continua: false, jornada_semanal: 40, folgas_permitidas: [2, 3, 4], situacao: "rascunho",
    config, equipe: e.equipe, cobertura: e.cobertura, alertas: [], alertas_base: null, analise: null, analise_pendente: false, analisado_em: null, criado_em: ANTES, publicado_em: null, atualizado_em: ANTES,
    filial: { id: LOJA, codigo: "T01", nome: "Loja de teste" }, autor: null, publicador: null, ...o,
  };
}
function usar(o: Partial<Parameters<typeof entrar>[0]> & { opcoes?: Linha[] } = {}) {
  const { opcoes = [opcao()], ...resto } = o;
  const tabelas = { esc_simulacoes: opcoes };
  const e = entrar({ papel: "gerente", tabelas, ...resto });
  t.banco = e.banco;
  return { ...e, tabelas };
}
const resposta = async (acao: Promise<unknown>) => {
  const r = await acao.catch((e: Error) => e.message);
  if (typeof r !== "string") return r;
  const u = new URL(r.replace("REDIRECT ", ""), "http://x");
  return { erro: u.searchParams.get("erro"), ok: u.searchParams.get("ok") };
};
const daEscala = (e: ReturnType<typeof usar>) => e.gravacoes.filter((g) => g.tabela === "esc_simulacoes");
const auditoria = (e: ReturnType<typeof usar>) => e.gravacoes.filter((g) => g.tabela === "audit_logs").flatMap((g) => g.valores);

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("publicar a escala oficial", () => {
  const oficial = () => opcao({ id: OFICIAL, opcao: 2, situacao: "oficial" });
  const publicar = (o: Record<string, string> = {}) => resposta(publicarSimulacao(formulario({ id: NOVA, volta: `/escalas/simulacao/${LOTE}`, ...o })) as Promise<unknown>);
  const comFuncao = { esc_publicar: () => OFICIAL };

  it.each([["com a migração", comFuncao], ["sem a migração", {}]])("%s: o que impede de publicar é visto antes de tirar a anterior", async (_, rpc) => {
    const e = usar({ opcoes: [opcao({}, "2027-01-08"), oficial()], rpc }); // sábado a sexta
    expect(await publicar({ continua: "1" })).toMatchObject({ erro: expect.stringContaining("pelo menos uma semana inteira") });
    expect(daEscala(e)).toEqual([]);
    expect(e.funcoes()).toEqual([]);
    expect(e.tabelas.esc_simulacoes.map((s) => s.situacao)).toEqual(["rascunho", "oficial"]);
  });

  it("a troca é uma chamada só, com a versão que foi conferida", async () => {
    const e = usar({ opcoes: [opcao(), oficial()], rpc: comFuncao });
    expect(await publicar({ continua: "1" })).toEqual({ erro: null, ok: "Escala oficial de 02/01/2027 a 31/01/2027 publicada para T01. Ela segue valendo nos próximos períodos até outra ser publicada. A anterior ficou como substituída." });
    expect(e.chamadas.map((c) => [c.funcao, c.valores])).toEqual([["esc_publicar", { p_id: NOVA, p_continua: true, p_lida_em: ANTES }]]);
    expect(daEscala(e)).toEqual([]);
    expect(auditoria(e)).toMatchObject([{ acao: "editar", registro_id: NOVA, valor_novo: { situacao: "oficial", continua: true, substituiu: OFICIAL } }]);
  });

  it("recusa do banco: diz por quê, não tenta de outro jeito e não registra publicação", async () => {
    const e = usar({ opcoes: [opcao(), oficial()], rpc: { esc_publicar: () => new ErroDoBanco("A escala mudou enquanto era publicada. Confira como ficou e publique de novo.") } });
    expect(await publicar()).toMatchObject({ erro: "Não publiquei: A escala mudou enquanto era publicada. Confira como ficou e publique de novo." });
    expect([daEscala(e), auditoria(e)]).toEqual([[], []]);
  });

  it("sem a migração, publica com as duas gravações de antes", async () => {
    const e = usar({ opcoes: [opcao(), oficial()] });
    expect(await publicar()).toMatchObject({ erro: null, ok: expect.stringContaining("A anterior ficou como substituída.") });
    expect(e.tabelas.esc_simulacoes.map((s) => s.situacao)).toEqual(["oficial", "substituida"]);
  });

  it("escala que mudou depois que a pessoa abriu a tela não é publicada sem ela ver", async () => {
    const e = usar({ opcoes: [opcao({ atualizado_em: DEPOIS })], rpc: comFuncao });
    expect(await publicar({ lida: ANTES })).toMatchObject({ erro: expect.stringContaining("mudou depois que você abriu a tela") });
    expect(e.funcoes()).toEqual([]);
    expect(await publicar({ lida: DEPOIS })).toMatchObject({ erro: null });
  });

  it("opção que já foi publicada ou descartada: diz isso", async () => {
    usar({ opcoes: [oficial()], rpc: comFuncao });
    expect(await publicar()).toEqual({ erro: "Esta opção já foi publicada ou descartada. Atualize a página." });
    expect(await publicar({ id: OFICIAL })).toEqual({ erro: "Esta opção já foi publicada ou descartada. Atualize a página." });
  });
});

describe("ajustar um dia", () => {
  const ajuste = (o: Partial<AjusteTurno> = {}): AjusteTurno => ({ pessoaId: ANA, data: 4, status: "trabalho", inicio: "10:00", fim: "19:00", intervaloInicio: "14:00", intervaloFim: "15:00", ...o });
  const turno = (e: ReturnType<typeof usar>, pessoaId: string, data: number) => (e.tabelas.esc_simulacoes[0].equipe as PessoaEscala[]).find((p) => p.id === pessoaId)?.turnos.find((x) => x.data === data);
  const mudanca = expect.stringContaining("mudou esta escala depois que você abriu a tela, e o seu ajuste não foi salvo");

  it("quem abriu a tela antes da mudança do colega é avisado, e o ajuste do colega fica", async () => {
    const e = usar();
    expect((await ajustarDia(NOVA, ajuste(), "dia", ANTES)).erro).toBeUndefined();
    e.tabelas.esc_simulacoes[0].atualizado_em = DEPOIS; // no banco, quem troca a versão é o gatilho
    expect(await ajustarDia(NOVA, ajuste({ pessoaId: BIA, inicio: "11:00", fim: "20:00", intervaloInicio: "", intervaloFim: "" }), "dia", ANTES)).toEqual({ erro: mudanca, mudou: true });
    expect(turno(e, ANA, 4)).toMatchObject({ inicio: "10:00", fim: "19:00" });
    expect(daEscala(e)).toHaveLength(1);
    // com a tela atualizada, os dois ajustes ficam
    expect((await ajustarDia(NOVA, ajuste({ pessoaId: BIA, inicio: "11:00", fim: "20:00", intervaloInicio: "", intervaloFim: "" }), "dia", DEPOIS)).erro).toBeUndefined();
    expect([turno(e, ANA, 4)?.inicio, turno(e, BIA, 4)?.inicio]).toEqual(["10:00", "11:00"]);
  });

  it("mudança que chega entre ler e gravar também não é apagada", async () => {
    const opcoes = [opcao()];
    const e = usar({ opcoes, falhar: (c) => void (c.operacao === "alterar" && (opcoes[0].atualizado_em = DEPOIS)) });
    const antes = structuredClone(turno(e, ANA, 4));
    expect(await ajustarDia(NOVA, ajuste())).toEqual({ erro: mudanca, mudou: true });
    expect(turno(e, ANA, 4)).toEqual(antes);
    expect(auditoria(e)).toEqual([]);
  });

  it("a auditoria guarda a pessoa, o dia, como era e como ficou", async () => {
    const e = usar();
    const era = turno(e, ANA, 4)!;
    await ajustarDia(NOVA, ajuste(), "dia", ANTES);
    const texto = era.status === "folga" ? "folga" : `${era.inicio} às ${era.fim}, almoço ${era.intervaloInicio} às ${era.intervaloFim}`;
    expect(auditoria(e)).toEqual([
      expect.objectContaining({ acao: "editar", entidade: "esc_simulacoes", registro_id: NOVA, valor_anterior: { "04/01": texto }, valor_novo: { filial: "T01", opcao: 1, pessoa: "Ana de Teste", "04/01": "10:00 às 19:00, almoço 14:00 às 15:00" } }),
    ]);
  });

  it("folga trocada: a auditoria mostra os dois dias", async () => {
    const e = usar();
    const turnos = (e.tabelas.esc_simulacoes[0].equipe as PessoaEscala[])[0].turnos;
    const semana = turnos.filter((x) => x.data >= 4 && x.data <= 10);
    const [folga, trabalho] = [semana.find((x) => x.status === "folga")!, semana.find((x) => x.status === "trabalho")!];
    const r = await ajustarDia(NOVA, { pessoaId: ANA, data: trabalho.data, status: "folga" }, "dia", ANTES);
    expect(r.movidaDe).toBeTruthy();
    const [a] = auditoria(e) as { valor_anterior: Record<string, string>; valor_novo: Record<string, string> }[];
    expect(Object.keys(a.valor_anterior)).toHaveLength(2);
    const dia = (n: number) => `${String(n).padStart(2, "0")}/01`;
    expect(a.valor_novo[dia(trabalho.data)]).toBe("folga");
    expect(a.valor_anterior[dia(r.movidaDe!)]).toBe("folga");
    expect(folga).toBeTruthy();
  });
});

describe("atualizar pendências", () => {
  it("não grava por cima de um ajuste que chegou no meio", async () => {
    const opcoes = [opcao({ analise_pendente: true })];
    const e = usar({ opcoes, falhar: (c) => void (c.operacao === "alterar" && (opcoes[0].atualizado_em = DEPOIS)) });
    const r = await resposta(reanalisarSimulacao(formulario({ id: NOVA, volta: `/escalas/simulacao/${LOTE}` })));
    expect(r).toMatchObject({ erro: expect.stringContaining("Clique de novo") });
    expect(e.tabelas.esc_simulacoes[0].analise_pendente).toBe(true);
  });

  it("sem ninguém no meio, grava a análise", async () => {
    const e = usar({ opcoes: [opcao({ analise_pendente: true })] });
    expect(await resposta(reanalisarSimulacao(formulario({ id: NOVA, volta: `/escalas/simulacao/${LOTE}` })))).toMatchObject({ erro: null });
    expect(e.tabelas.esc_simulacoes[0].analise_pendente).toBe(false);
  });
});
