import { beforeEach, describe, expect, it, vi } from "vitest";
import { diaDaRodadaEsperada, diasSemRetorno, rodadaAtrasada, situacaoDaRodada } from "@/lib/conciliacao/rodada";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown, servico: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => banco.servico }));
// cache() do React só existe no servidor de componentes; aqui a função é chamada direto
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: <T,>(f: T) => f }));

import { carregarRobos } from "@/lib/data/robos";
import { chaveBunkerServico, chavesOmieServico, credenciaisClickServico, credenciaisTrier, credenciaisTrierServico, motivoSemTrier } from "@/lib/integracoes/segredos";

const faixa = (o: { id?: string; erro?: string; semDados?: string } = {}) => ({ faixa: "Lojas (1–10)", ...o });
const AGORA = new Date("2026-12-22T14:00:00Z"); // terça, 11h em São Paulo

describe("situação da rodada automática", () => {
  it("só é completa quando todas as faixas foram conciliadas", () => {
    expect(situacaoDaRodada({ faixas: [faixa({ id: "a" }), faixa({ id: "b" })] })).toMatchObject({ situacao: "concluida", tom: "sucesso" });
  });
  it("nenhuma faixa com retorno do banco não é sucesso", () => {
    const s = situacaoDaRodada({ faixas: [faixa({ semDados: "x" }), faixa({ semDados: "y" })] });
    expect(s).toMatchObject({ situacao: "sem_retorno", tom: "atencao" });
    expect(s.titulo).toMatch(/Nada foi conciliado/);
  });
  it("separa faixa sem retorno de faixa com erro", () => {
    expect(situacaoDaRodada({ faixas: [faixa({ id: "a" }), faixa({ semDados: "x" })] }).situacao).toBe("parte_sem_retorno");
    const s = situacaoDaRodada({ faixas: [faixa({ id: "a" }), faixa({ erro: "sem tempo" }), faixa({ semDados: "x" })] });
    expect(s).toMatchObject({ situacao: "incompleta", tom: "atencao" });
    expect(s.titulo).toContain("1 de 3 faixas");
  });
  it("todas com erro, ou erro geral, é falha", () => {
    expect(situacaoDaRodada({ faixas: [faixa({ id: "a" })], faltam: ["Varela (1–112)", "Itajaí (201–205)"] })).toMatchObject({ situacao: "em_andamento", tom: "atencao", titulo: "Conciliou 1 de 3 faixas; faltam Varela (1–112) e Itajaí (201–205)" });
    expect(situacaoDaRodada({ faixas: [faixa({ erro: "x" })] })).toMatchObject({ situacao: "falhou", tom: "perigo" });
    expect(situacaoDaRodada({ erro: "Trier fora do ar", faixas: [] })).toMatchObject({ situacao: "falhou", tom: "perigo" });
  });
  it("rodada pulada não é sucesso", () => {
    expect(situacaoDaRodada({ pulado: "sem usuário", faixas: [] })).toMatchObject({ situacao: "nao_rodou", tom: "atencao" });
  });
});

describe("rodada que não aconteceu", () => {
  it("espera a rodada de hoje só depois das 10h de Brasília", () => {
    expect(diaDaRodadaEsperada(new Date("2026-12-22T12:59:00Z"))).toBe("2026-12-21");
    expect(diaDaRodadaEsperada(new Date("2026-12-22T13:00:00Z"))).toBe("2026-12-22");
  });
  it("no domingo e na segunda cedo vale a de sábado", () => {
    expect(diaDaRodadaEsperada(new Date("2026-12-20T15:00:00Z"))).toBe("2026-12-19");
    expect(diaDaRodadaEsperada(new Date("2026-12-21T10:00:00Z"))).toBe("2026-12-19");
  });
  it("compara pelo dia de São Paulo, não pelo UTC", () => {
    // 01h UTC do dia 22 ainda é dia 21 em São Paulo
    expect(rodadaAtrasada("2026-12-22T01:00:00Z", AGORA)).toBe(true);
    expect(rodadaAtrasada("2026-12-22T12:10:00Z", AGORA)).toBe(false);
  });
  it("conta os dias sem retorno do banco", () => {
    expect(diasSemRetorno(null, AGORA)).toBeNull();
    expect(diasSemRetorno("2026-12-18T19:24:00Z", AGORA)).toBe(3);
    expect(diasSemRetorno("2026-12-22T13:00:00Z", AGORA)).toBe(0);
  });
});

const arquivo = (i: number, extra: object = {}) => ({ id: `arq-${String(i).padStart(5, "0")}`, nome: `r${i}.ret`, origem: "agente", tipo: "dda_ret", enviado_em: new Date(AGORA.getTime() - i * 60_000).toISOString(), meta: { qtd: 2 }, ...extra });
const SEGREDOS = { integracao_posso_ler: () => true, integracao_ler_segredos_servico: () => [{ nome: "integ_trier_usuario", valor: "robo" }, { nome: "integ_trier_senha", valor: "segredo-de-teste" }] };
function montar(o: Opcoes = {}) {
  const tudo: Opcoes = {
    tabelas: { conc_arquivos: [], integracao_diagnosticos: [], conc_config: [], conc_agentes: [], ...o.tabelas },
    rpc: { ...SEGREDOS, ...o.rpc },
    falhar: o.falhar,
  };
  banco.atual = supabaseFalso(tudo);
  banco.servico = supabaseFalso(tudo);
}

describe("carregarRobos", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const v of ["TRIER_USUARIO", "TRIER_SENHA", "BUNKER_AUTH_CODE", "OMIE_VARELA_APP_KEY", "OMIE_VARELA_APP_SECRET"]) vi.stubEnv(v, "");
  });

  it("sem nenhum arquivo: listas vazias e nenhuma falha", async () => {
    montar();
    const r = await carregarRobos({ admin: true, agora: AGORA });
    expect(r.falhas).toEqual([]);
    expect(r).toMatchObject({ diario: [], recebidos: [], buscas: [], agentes: [], ultima: { resultado: null } });
  });

  it("consulta que falha volta null e é dita pelo nome, sem virar lista vazia", async () => {
    montar({ falhar: (c) => (c.tabela === "conc_arquivos" ? "canceling statement due to statement timeout" : undefined) });
    const r = await carregarRobos({ admin: true, agora: AGORA });
    expect(r.diario).toBeNull();
    expect(r.recebidos).toBeNull();
    expect(r.falhas).toEqual(expect.arrayContaining(["os retornos recebidos por dia", "os últimos arquivos do agente", "as últimas buscas no Trier"]));
    // o que não depende dessa tabela continua valendo
    expect(r.ultima).toEqual({ resultado: null });
    expect(r.credenciais?.usuario).toBe("robo");
  });

  it("nunca rodou é diferente de não consegui ler a última rodada", async () => {
    montar({ falhar: (c) => (c.tabela === "conc_config" ? "falhou" : undefined) });
    const r = await carregarRobos({ admin: false, agora: AGORA });
    expect(r.ultima).toBeNull();
    expect(r.config).toBeNull();
    expect(r.falhas).toContain("a última conciliação automática");
  });

  it.each([1, 1001, 5001])("traz os %i retornos dos últimos 60 dias, sem cortar em 1.000", async (n) => {
    montar({ tabelas: { conc_arquivos: Array.from({ length: n }, (_, i) => arquivo(i)) } });
    const r = await carregarRobos({ admin: true, agora: AGORA });
    expect(r.diario).toHaveLength(n);
    expect(new Set(r.diario!.map((a) => a.id)).size).toBe(n);
  });

  it("quem não é administrador não consulta as chaves dos agentes", async () => {
    montar({ falhar: (c) => (c.tabela === "conc_agentes" ? "permission denied" : undefined) });
    const r = await carregarRobos({ admin: false, agora: AGORA });
    expect(r.agentes).toEqual([]);
    expect(r.falhas).toEqual([]);
  });
});

describe("credenciais das integrações", () => {
  beforeEach(() => {
    for (const v of ["TRIER_USUARIO", "TRIER_SENHA", "BUNKER_AUTH_CODE", "OMIE_VARELA_APP_KEY", "OMIE_VARELA_APP_SECRET"]) vi.stubEnv(v, "");
  });
  // o PostgREST responde com { error }, não com exceção
  const foraDoAr = (c: { tabela: string }) => (c.tabela === "rpc:integracao_ler_segredos_servico" ? "connection reset" : undefined);

  it("não cadastrado e leitura que falhou dão mensagens diferentes", async () => {
    montar({ rpc: { integracao_ler_segredos_servico: () => [] } });
    const sem = await credenciaisTrier(banco.atual as never);
    expect(sem).toMatchObject({ usuario: "", origem: null });
    expect(sem.erro).toBeUndefined();
    expect(motivoSemTrier(sem)).toMatch(/administrador cadastra/);

    montar({ falhar: foraDoAr });
    for (const c of [await credenciaisTrier(banco.atual as never), await credenciaisTrierServico(banco.servico as never)]) {
      expect(c.erro).toMatch(/connection reset/);
      expect(motivoSemTrier(c)).toMatch(/Tente de novo/);
    }
  });

  it("sem permissão continua caindo no ambiente, sem virar falha", async () => {
    montar({ rpc: { integracao_posso_ler: () => false } });
    const c = await credenciaisTrier(banco.atual as never);
    expect(c.erro).toBeUndefined();
    vi.stubEnv("TRIER_USUARIO", "do-ambiente");
    vi.stubEnv("TRIER_SENHA", "senha-de-teste");
    expect(await credenciaisTrier(banco.atual as never)).toMatchObject({ usuario: "do-ambiente", origem: "ambiente" });
  });

  it("chaves de Omie, Bunker e Click: null só quando não há cadastro", async () => {
    montar({ rpc: { integracao_ler_segredos_servico: () => [] } });
    const admin = banco.servico as never;
    await expect(chavesOmieServico(admin, "varela")).resolves.toBeNull();
    await expect(chaveBunkerServico(admin)).resolves.toBeNull();
    await expect(credenciaisClickServico(admin)).resolves.toBeNull();
    montar({ falhar: foraDoAr });
    const fora = banco.servico as never;
    await expect(chavesOmieServico(fora, "varela")).rejects.toThrow(/connection reset/);
    await expect(chaveBunkerServico(fora)).rejects.toThrow(/connection reset/);
    await expect(credenciaisClickServico(fora)).rejects.toThrow(/connection reset/);
  });
});
