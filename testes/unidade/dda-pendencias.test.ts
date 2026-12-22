// Pendências de uma conciliação para a outra: o que foi enviado à Omie continua resolvido; o que só tinha conciliado sozinho reabre.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { bancoDda, boleto, CONHECIDO, conteudo, EU, FAIXA, titulo } from "./dda-apoio";

vi.mock("@/lib/conciliacao/leitores", async () => (await import("./dda-apoio")).leitoresFalsos);
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => null }));
vi.mock("@/lib/conciliacao/omie-api", async (original) => ({ ...(await original<object>()), chavesOmie: async () => ({ app_key: "k", app_secret: "s" }), todosTitulosOmie: async () => [] }));

import { chaveSemFornecedor, codigoDaConta } from "@/lib/conciliacao/chave";
import { Omie } from "@/lib/conciliacao/omie";
import { CONFIG_OMIE_PADRAO, desfazerEnvio, enviarExatosAutomatico, gerarPlanilhaOmie } from "@/lib/conciliacao/omie-envio";
import { reaplicarRegras } from "@/lib/conciliacao/regras";
import { executarConciliacao } from "@/lib/conciliacao/servico";

// o CNPJ …/0001 é o da matriz, que é a filial 301
const FILIAIS = { porFilial: new Map(), porCnpj: new Map([["77000000000100", 301], ...[301, 302, 421].map((f) => [`77000000${String(f).padStart(4, "0")}00`, f] as [string, number])]), codigos: [301, 302, 421] };
type Banco = ReturnType<typeof bancoDda>;
type Pendencia = { chave: string; status: string; auto: boolean; motivo: string | null; historico: { status: string; por: string; motivo: string }[] };
const cliente = (b: Banco) => b as unknown as SupabaseClient<Database>;
const pendencias = (b: Banco) => b.tabelas.conc_pendencias as unknown as Pendencia[];
const conciliar = (b: Banco) => executarConciliacao(cliente(b), EU, FAIXA, { filiais: FILIAIS });
const conc = (b: Banco, id: string) => b.tabelas.conc_conciliacoes.find((c) => c.id === id) as never;
const enviar = (b: Banco, id: string, chaves: string[]) => gerarPlanilhaOmie(cliente(b), EU, conc(b, id), chaves, CONFIG_OMIE_PADRAO);

/** Um boleto sem título (só no DDA) e um título sem boleto (só no Trier). */
function soDdaESoTrier() {
  conteudo.boletos = [boleto({ n: 1, valor: 100 })];
  conteudo.titulos = [titulo({ doc: "900/01-0", forn: "OUTRO QUALQUER", valor: 9999 })];
}
const doBoleto = (b: Banco) => pendencias(b).find((p) => p.chave.startsWith("DDA"))!;

const conhecido = () => ({ tabelas: { conc_aprendizado: [{ ...CONHECIDO }] } });
beforeEach(() => {
  conteudo.planilha = false;
  soDdaESoTrier();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("conta enviada à Omie", () => {
  it("continua resolvida na conciliação seguinte e só volta depois que alguém desfaz o envio", async () => {
    const b = bancoDda();
    const r1 = await conciliar(b);
    expect(doBoleto(b)).toMatchObject({ status: "pendente" });
    const env = await enviar(b, r1.id, [doBoleto(b).chave]);
    expect(doBoleto(b)).toMatchObject({ status: "resolvido", auto: true, motivo: "Enviado ao Omie" });

    for (const rodada of ["2ª", "3ª"]) {
      const r = await conciliar(b);
      expect(doBoleto(b), rodada).toMatchObject({ status: "resolvido", auto: true, motivo: "Enviado ao Omie" });
      expect(r.pendencias, rodada).toMatchObject({ novas: 0, reabertas: 0 });
    }

    // o arquivo da planilha tem um id que o banco falso inventa: o lote precisa de um id de verdade
    const arquivo = "00000000-0000-4000-8000-00000000a001";
    for (const e of b.tabelas.conc_enviados_omie) if (e.arquivo_id === env.arquivoId) e.arquivo_id = arquivo;
    await desfazerEnvio(cliente(b), EU, "Pessoa", `arq:${arquivo}`, "planilha errada");
    expect(doBoleto(b)).toMatchObject({ status: "pendente" });
    await conciliar(b);
    expect(doBoleto(b)).toMatchObject({ status: "pendente" });
  });

  it("envio desfeito com a pendência ainda fechada: a conciliação reabre", async () => {
    const b = bancoDda();
    const r1 = await conciliar(b);
    await enviar(b, r1.id, [doBoleto(b).chave]);
    b.tabelas.conc_enviados_omie[0].desfeito_em = "2026-12-22T12:00:00Z";
    const r = await conciliar(b);
    expect(doBoleto(b)).toMatchObject({ status: "pendente", auto: false });
    expect(r.pendencias.reabertas).toBe(1);
  });

  it("conta que já estava na Omie e vira pendência nasce resolvida; desfazer o envio abre", async () => {
    conteudo.titulos = [titulo({ doc: "100/01-0", valor: 100 }), titulo({ doc: "900/01-0", forn: "OUTRO QUALQUER", valor: 9999 })];
    const b = bancoDda(conhecido());
    const r1 = await conciliar(b);
    expect(doBoleto(b), "bateu exato: não há pendência").toBeUndefined();
    const exata = b.tabelas.conc_itens.find((i) => i.grupo === "exato")!;
    await enviar(b, r1.id, [String(exata.chave)]);

    soDdaESoTrier(); // o título saiu do Trier: o boleto fica só no banco
    const r2 = await conciliar(b);
    expect(doBoleto(b)).toMatchObject({ status: "resolvido", auto: true, motivo: "Enviado ao Omie" });
    expect(r2.pendencias).toMatchObject({ novas: 0, reabertas: 0, resolvidasAuto: 1 });

    const arquivo = "00000000-0000-4000-8000-00000000a002";
    for (const e of b.tabelas.conc_enviados_omie) e.arquivo_id = arquivo;
    await desfazerEnvio(cliente(b), EU, "Pessoa", `arq:${arquivo}`, "lançada errado");
    expect(doBoleto(b)).toMatchObject({ status: "pendente" });
  });

  it("a que a versão antiga reabriu por engano fecha sozinha; a que uma pessoa abriu fica como está", async () => {
    const montar = async (por: string) => {
      const b = bancoDda();
      const r1 = await conciliar(b);
      await enviar(b, r1.id, [doBoleto(b).chave]);
      const p = doBoleto(b);
      Object.assign(p, { status: "pendente", auto: false });
      p.historico.push({ status: "pendente", quando: "2026-12-22T15:00:00Z", por, motivo: "x" } as never);
      // atribuir a alguém depois não muda quem abriu
      p.historico.push({ status: "pendente", quando: "2026-12-22T15:10:00Z", por: "Maria", motivo: "Atribuída para João" } as never);
      const r = await conciliar(b);
      return { p: doBoleto(b), r };
    };
    const engano = await montar("sistema");
    expect(engano.p).toMatchObject({ status: "resolvido", motivo: "Enviado ao Omie" });
    expect(engano.r.pendencias.resolvidasAuto).toBe(1);
    expect((await montar("Maria")).p).toMatchObject({ status: "pendente" });
  });

  it("a que só tinha conciliado sozinha continua reabrindo quando o problema volta", async () => {
    const b = bancoDda(conhecido());
    await conciliar(b);
    conteudo.titulos.push(titulo({ doc: "100/01-0", valor: 100 }));
    await conciliar(b);
    expect(doBoleto(b)).toMatchObject({ status: "resolvido", motivo: "Conciliou automaticamente" });
    soDdaESoTrier();
    const r = await conciliar(b);
    expect(doBoleto(b)).toMatchObject({ status: "pendente", auto: false, motivo: null });
    expect(r.pendencias.reabertas).toBe(1);
  });

  it("sem conseguir ler os envios, a conciliação para e nada fica gravado pela metade", async () => {
    const b = bancoDda({ falhar: (c) => (c.tabela === "conc_enviados_omie" ? "canceling statement due to statement timeout" : undefined) });
    await expect(conciliar(b)).rejects.toThrow(/timeout/);
    expect(b.tabelas.conc_conciliacoes).toEqual([]);
    expect(b.tabelas.conc_pendencias ?? []).toEqual([]);
  });

  it("regra que deixou de valer não reabre o que já está na Omie", async () => {
    const regra = { id: "r1", nome: "Teste", ativo: true, ordem: 1, nome_contem: "FORNECEDOR UM", cnpj_raiz: null, filiais: [], valor_min: null, valor_max: null, problemas: [], categoria_omie: null, departamento_omie: null, pendencia_acao: "resolvido", pendencia_motivo: "sempre igual" };
    for (const [enviada, status] of [[true, "resolvido"], [false, "pendente"]] as const) {
      const b = bancoDda({ tabelas: { conc_regras: [{ ...regra }] } });
      const r1 = await conciliar(b);
      expect(doBoleto(b)).toMatchObject({ status: "resolvido", regra_id: "r1" });
      if (enviada) await enviar(b, r1.id, [doBoleto(b).chave]);
      const reaplicado = structuredClone(b.tabelas.conc_pendencias);
      const r = await reaplicarRegras(cliente(b), []);
      expect(doBoleto(b), `reaplicar, enviada: ${enviada}`).toMatchObject({ status, regra_id: null });
      expect(r.reabertas).toBe(enviada ? 0 : 1);
      b.tabelas.conc_pendencias.splice(0, Infinity, ...reaplicado);
      b.tabelas.conc_regras.length = 0;
      await conciliar(b);
      expect(doBoleto(b), `conciliar, enviada: ${enviada}`).toMatchObject({ status, regra_id: null });
    }
  });
});

describe("o boleto da matriz troca de filial quando o título aparece", () => {
  const matriz = (o = {}) => boleto({ n: 7, valor: 500, fil: null, ...o });
  const doCodigo = (b: Banco) => pendencias(b).filter((p) => p.chave.startsWith("DDA"));
  beforeEach(() => {
    conteudo.boletos = [matriz()];
    conteudo.titulos = [titulo({ doc: "900/01-0", forn: "OUTRO QUALQUER", valor: 9999 })];
  });
  const comTitulo = (o = {}) => (conteudo.titulos = [titulo({ doc: "700/01-0", fil: 421, valor: 500, ...o }), titulo({ doc: "900/01-0", forn: "OUTRO QUALQUER", valor: 9999 })]);

  it("bateu com um título de outra filial: uma pendência só, já resolvida", async () => {
    const b = bancoDda(conhecido());
    await conciliar(b);
    const antes = doCodigo(b)[0].chave;
    comTitulo();
    await conciliar(b);
    expect(b.tabelas.conc_itens.some((i) => String(i.chave).endsWith("|421")), "a chave do item mudou mesmo").toBe(true);
    expect(doCodigo(b)).toHaveLength(1);
    expect(doCodigo(b)[0]).toMatchObject({ chave: antes, status: "resolvido", motivo: "Conciliou automaticamente" });
  });

  it("continua com problema na outra filial: a decisão, o responsável e o histórico vão junto", async () => {
    const b = bancoDda(conhecido());
    await conciliar(b);
    const p = doCodigo(b)[0] as unknown as Record<string, unknown>;
    Object.assign(p, { status: "justificado", auto: false, motivo: "combinado", decidido_em: "2026-12-22T14:00:00Z", responsavel: "u1", criado_em: "2026-12-01T12:00:00Z" });
    (p.historico as unknown[]).push({ status: "justificado", quando: "2026-12-22T14:00:00Z", por: "Maria", motivo: "combinado" });
    comTitulo({ venc: "2026-12-30" }); // casa com vencimento diferente
    const r = await conciliar(b);
    const [so, ...mais] = doCodigo(b) as unknown as (Pendencia & { problema: string; responsavel: string; criado_em: string })[];
    expect(mais).toEqual([]);
    expect(so).toMatchObject({ problema: "DATA", status: "justificado", motivo: "combinado", responsavel: "u1", criado_em: "2026-12-01T12:00:00Z" });
    expect(so.chave.endsWith("|421")).toBe(true);
    expect(so.historico.map((h) => h.motivo)).toEqual(["Encontrada na conciliação", "combinado", expect.stringContaining("para a 421")]);
    expect(r.pendencias).toMatchObject({ novas: 0, reabertas: 0 });
  });

  it("duas que ficaram de antes viram uma, com a decisão mais nova de uma pessoa", async () => {
    const b = bancoDda(conhecido());
    await conciliar(b);
    const [antiga] = doCodigo(b) as unknown as Record<string, unknown>[];
    const outra = { ...antiga, id: "x", chave: String(antiga.chave).replace(/\|.*/, "|305"), filial: 305, status: "justificado", auto: false, motivo: "já conferido", decidido_em: "2026-12-22T14:00:00Z" };
    b.tabelas.conc_pendencias.push(outra);
    await conciliar(b);
    expect(doCodigo(b)).toHaveLength(1);
    expect(doCodigo(b)[0]).toMatchObject({ chave: antiga.chave, status: "justificado", motivo: "já conferido" });
  });

  it("a de filial de outra faixa não é mexida", async () => {
    const b = bancoDda(conhecido());
    await conciliar(b);
    const [antiga] = doCodigo(b) as unknown as Record<string, unknown>[];
    b.tabelas.conc_pendencias.push({ ...antiga, id: "x", chave: String(antiga.chave).replace(/\|.*/, "|12"), filial: 12 });
    comTitulo();
    await conciliar(b);
    expect(doCodigo(b).find((p) => p.chave.endsWith("|12"))).toMatchObject({ status: "pendente" });
  });

  it("enviada com uma filial, continua resolvida com a outra; o envio automático respeita quem desfez", async () => {
    const b = bancoDda(conhecido());
    const r1 = await conciliar(b);
    await enviar(b, r1.id, [doCodigo(b)[0].chave]);
    comTitulo({ venc: "2026-12-30" });
    await conciliar(b);
    expect(doCodigo(b)).toHaveLength(1);
    expect(doCodigo(b)[0]).toMatchObject({ status: "resolvido", motivo: "Enviado ao Omie" });

    b.tabelas.conc_enviados_omie[0].desfeito_em = "2026-12-22T16:00:00Z";
    comTitulo();
    const r = await conciliar(b);
    for (const e of ["nazario", "varela"]) (b.tabelas.conc_config ??= []).push({ chave: `omie_${e}`, valor: { testado: true } });
    Object.assign(conc(b, r.id) as unknown as Record<string, unknown>, { criado_em: "2026-12-22T12:00:00Z" });
    const auto = await enviarExatosAutomatico(cliente(b), conc(b, r.id), Date.now() + 60_000, new Set());
    expect(auto).toMatchObject({ enviadas: 0, erros: 0, motivo: "nenhum 'Bateu exato' novo" });
  });

  it("sem a migração 0351 funciona como antes", async () => {
    const b = bancoDda({ ...conhecido(), semFuncao: ["conc_pendencias_dos_codigos"] });
    const r1 = await conciliar(b);
    await enviar(b, r1.id, [doCodigo(b)[0].chave]);
    const r2 = await conciliar(b);
    expect(doCodigo(b)[0]).toMatchObject({ status: "resolvido", motivo: "Enviado ao Omie" });
    expect(r2.pendencias).toMatchObject({ novas: 0, reabertas: 0 });
  });
});

describe("dois fornecedores com o mesmo número de documento na mesma filial", () => {
  const doTitulo = (b: Banco) => pendencias(b).filter((p) => p.chave.startsWith("TR")) as unknown as (Pendencia & { beneficiario: string })[];
  const dois = () => (conteudo.titulos = [titulo({ doc: "123/01-0", forn: "FORNECEDOR ALFA", valor: 700 }), titulo({ doc: "123/01-0", forn: "Fornecedor  Béta", valor: 800 })]);
  beforeEach(() => void (conteudo.planilha = true));

  it("são duas pendências, e a decisão de uma não vale para a outra", async () => {
    dois();
    const b = bancoDda();
    await conciliar(b);
    expect(doTitulo(b).map((p) => p.beneficiario).sort()).toEqual(["FORNECEDOR ALFA", "Fornecedor  Béta"]);
    const alfa = doTitulo(b).find((p) => p.beneficiario === "FORNECEDOR ALFA")!;
    Object.assign(alfa, { status: "justificado", auto: false, motivo: "combinado" });
    await conciliar(b);
    expect(Object.fromEntries(doTitulo(b).map((p) => [p.beneficiario, p.status]))).toEqual({ "FORNECEDOR ALFA": "justificado", "Fornecedor  Béta": "pendente" });
  });

  it("a pendência gravada sem o fornecedor na chave passa para ele, com a decisão, e não para o outro", async () => {
    dois();
    const b = bancoDda({ tabelas: { conc_pendencias: [{ chave: "TR301-123/01-0|301", problema: "SO_TRIER", filial: 301, beneficiario: "FORNECEDOR ALFA", valor: 700, status: "justificado", auto: false, motivo: "combinado", decidido_em: "2026-12-20T12:00:00Z", criado_em: "2026-12-10T12:00:00Z", visto_em: "2026-12-20T12:00:00Z", regra_id: null, responsavel: null, atribuido_em: null, historico: [{ status: "justificado", quando: "2026-12-20T12:00:00Z", por: "Maria", motivo: "combinado" }] }] } });
    const r = await conciliar(b);
    expect(doTitulo(b)).toHaveLength(2);
    expect(doTitulo(b).every((p) => /~[0-9A-Z]{6}\|301$/.test(p.chave))).toBe(true);
    expect(doTitulo(b).find((p) => p.beneficiario === "FORNECEDOR ALFA")).toMatchObject({ status: "justificado", motivo: "combinado", criado_em: "2026-12-10T12:00:00Z" });
    expect(doTitulo(b).find((p) => p.beneficiario !== "FORNECEDOR ALFA")).toMatchObject({ status: "pendente" });
    expect(r.pendencias).toMatchObject({ novas: 2, reabertas: 0 }); // o outro título e o boleto só no banco
  });

  it("a chave de título muda com o fornecedor (e não com acento, caixa ou espaço); a de boleto continua igual", () => {
    const item = (o: object) => ({ id: "x", tipo: "trier" as const, d: null, ts: [{ ...titulo({ doc: "123/01-0", ...o }), j: 0, m: null, resultado: "SO_TRIER" }], resultado: "SO_TRIER" });
    const alfa = Omie.chave(item({ forn: "FORNECEDOR ALFA" }));
    expect(Omie.chave(item({ forn: "FORNECEDOR BETA" }))).not.toBe(alfa);
    expect(Omie.chave(item({ forn: " Fornecedor   Álfa" }))).toBe(alfa);
    expect(codigoDaConta(alfa), "o código na Omie não muda").toBe("TR301-123/01-0");
    expect(chaveSemFornecedor(alfa)).toBe("TR301-123/01-0|301");
    expect(Omie.chaveComFornecedor("TR301-123/01-0|301", "FORNECEDOR ALFA")).toBe(alfa);
    expect(Omie.montarLinhas([item({ forn: "FORNECEDOR ALFA" })], CONFIG_OMIE_PADRAO)[0].B).toBe("TR301-123/01-0");
    const semTitulo = Omie.chave({ id: "b", tipo: "boleto", d: boleto({ n: 7 }), ts: [], resultado: "SO_DDA" });
    expect(semTitulo).toMatch(/^DDA[0-9A-Z]+\|$/);
    expect(chaveSemFornecedor(semTitulo)).toBe(semTitulo);
    expect(Omie.chaveComFornecedor(semTitulo, "FORNECEDOR ALFA")).toBe(semTitulo);
  });
});
