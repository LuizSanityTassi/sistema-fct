import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import type { PedidoVendasTrier, RespostaVendasTrier } from "@/lib/conciliacao/trier-robo";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({
  banco: null as unknown,
  depois: [] as (() => Promise<unknown>)[],
  /** O que o Trier devolve para cada pedido (null = o tempo acabou antes dele). */
  trier: (() => ({})) as unknown as (p: PedidoVendasTrier) => Partial<RespostaVendasTrier> | null,
  pedidos: [] as PedidoVendasTrier[],
  entrada: null as string | null,
  credenciais: { usuario: "u", senha: "s", url: "", origem: "sistema" } as Record<string, unknown>,
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (f: () => Promise<unknown>) => void t.depois.push(f) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
vi.mock("@/lib/auth/session", async (original) => ({ ...(await original<typeof import("@/lib/auth/session")>()), sessaoPara: async () => ({ id: "admin-1" }) }));
vi.mock("@/lib/integracoes/segredos", async (original) => ({ ...(await original<typeof import("@/lib/integracoes/segredos")>()), credenciaisTrier: async () => t.credenciais, credenciaisTrierServico: async () => t.credenciais }));
vi.mock("@/lib/conciliacao/trier-robo", async (original) => ({
  ...(await original<typeof import("@/lib/conciliacao/trier-robo")>()),
  buscarVendasHorarioTrier: async () => ({ restantes: [], ms: 1 }),
  buscarVendasTrier: async (_c: unknown, pedidos: PedidoVendasTrier[], aoReceber: (r: RespostaVendasTrier) => Promise<void>) => {
    if (t.entrada) throw new Error(t.entrada);
    const restantes: PedidoVendasTrier[] = [];
    for (const p of pedidos) {
      const r = t.trier(p);
      if (!r) restantes.push(p);
      else {
        t.pedidos.push(p);
        await aoReceber({ ...p, ms: 1, ...r });
      }
    }
    return { restantes, ms: 1000 };
  },
}));

import { buscarVendasAgora, relerVendas, type EstadoBuscaVendas, type EstadoReler } from "@/app/(app)/vendas/robo/actions";
import { GET as rotaHoje } from "@/app/api/cron/vendas-hoje/route";
import { GET as rotaTrier } from "@/app/api/cron/vendas-trier/route";
import { ehRelatorioVendas, pedidosPendentes, receitaPendente, lerReceitasGuardadas } from "@/lib/vendas/coleta";
import { lerColetaAnotando, mapaFiliaisTrier, relerColetas } from "@/lib/vendas/leitura";

type Admin = Parameters<typeof pedidosPendentes>[0];
const SEGREDO = "segredo-da-vercel-para-o-teste";
const AGORA = new Date("2026-12-22T14:00:00Z"); // 11h no Brasil

const excel = (linhas: unknown[][]) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), "r");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
};
const MEDIDAS = ["Qtd. Vendas", "Qtd. Itens", "Qtd. Unidades", "Valor Bruto", "Valor Descto", "Média Líquida", "Particip.(%)", "Valor Líquido"];
/** Vendas por data de uma filial, com a venda líquida informada. */
const porFilial = (venda: unknown) => excel([["", "TOTAL VENDAS"], ...MEDIDAS.map((x) => [x, null]), ["FILIAL: 1 F001 - LOJA"], ["TOTAL FILIAL:"], ...MEDIDAS.map((x) => [x, x === "Valor Líquido" ? venda : 1])]);
const CORTADO = excel([["o relatório veio pela metade"]]);
/** Receita do mês fechado (Vendas Produtos) de uma filial. */
const RECEITA = excel([["Data", "Total Vlr. Vend.", "Total Vlr. Custo"], ["Filial:", 1, "F001 - LOJA"], ["05/11/2026", 100, 60], ["Total Filial", 100, 60], ["Total Geral", 100, 60]]);

let coletas: Linha[] = [];
let vendas: Linha[] = [];
let rodadas: Linha[] = [];
let trocas: Linha[] = [];
type Montar = Opcoes & { semFuncao?: boolean; erroNaTroca?: string };

/** Banco falso com a função que troca o dia numa transação só (ou sem ela, como antes da migração 0310). */
function montar({ semFuncao, erroNaTroca, ...o }: Montar = {}) {
  coletas = (o.tabelas?.vendas_coletas ?? []).map((c, i) => ({ id: `c${i + 1}`, relatorio: "filiais", status: "ok", parcial: false, erro: null, lido_em: null, arquivo_b64: null, coletado_em: "2026-12-21T06:30:00Z", ...c }));
  vendas = o.tabelas?.vendas_filial_dia ?? [];
  rodadas = [];
  trocas = [];
  const falso = supabaseFalso({
    ...o,
    tabelas: { branches: [{ id: "b1", codigo: "F001" }], robo_execucoes: rodadas, ...o.tabelas, vendas_coletas: coletas, vendas_filial_dia: vendas },
    rpc: {
      robo_execucao_abrir: (a) => (rodadas.push({ id: `r${rodadas.length + 1}`, rotina: a.p_rotina }), `r${rodadas.length}`),
      vendas_divergencias_horario: () => [],
      ...o.rpc,
    },
  });
  const rpc = (nome: string, args: Linha = {}) => {
    if (nome !== "vendas_trocar") return falso.rpc(nome, args);
    if (semFuncao) return Promise.resolve({ data: null, error: { code: "PGRST202", message: "função não existe" } });
    if (erroNaTroca) return Promise.resolve({ data: null, error: { code: "57014", message: erroNaTroca } });
    const c = coletas.find((x) => x.id === args.p_coleta)!;
    const linhas = args.p_linhas as Linha[];
    trocas.push({ coleta: c.id, relatorio: c.relatorio, de: c.de, linhas });
    Object.assign(c, { lido_em: new Date().toISOString(), linhas: linhas.length, erro: null });
    if (c.relatorio === "filiais") vendas.splice(0, vendas.length, ...vendas.filter((v) => v.data !== c.de), ...linhas.map((l) => ({ ...l, data: c.de })));
    return Promise.resolve({ data: linhas.length, error: null });
  };
  t.banco = { ...falso, rpc };
  return t.banco as Admin;
}
const vendaDe = (dia: string) => vendas.filter((v) => v.data === dia).map((v) => v.venda);
const dia = (n: number) => `2026-11-${String(n).padStart(2, "0")}`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: AGORA });
  vi.stubEnv("CRON_SECRET", SEGREDO);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  t.depois = [];
  t.pedidos = [];
  t.entrada = null;
  t.trier = () => ({ xlsx: porFilial(100) });
  t.credenciais = { usuario: "u", senha: "s", url: "", origem: "sistema" };
});

describe("troca dos números do dia", () => {
  const ler = async (admin: Admin, arquivo: Buffer) => lerColetaAnotando(admin, { id: "c1", relatorio: "filiais", de: dia(5), ate: dia(5), arquivo_b64: arquivo.toString("base64") }, await mapaFiliaisTrier(admin));
  const antes = () => ({ vendas_coletas: [{ de: dia(5), ate: dia(5) }], vendas_filial_dia: [{ branch_id: "b1", data: dia(5), venda: 70 }] });

  it("erro na gravação: os números antigos continuam", async () => {
    const admin = montar({ tabelas: antes(), erroNaTroca: "tempo esgotado", falhar: (c) => (c.tabela === "vendas_filial_dia" && c.operacao === "inserir" ? "tempo esgotado" : undefined) });
    const r = await ler(admin, porFilial(100));
    expect(r.erro).toMatch(/tempo esgotado/);
    expect(vendaDe(dia(5))).toEqual([70]);
    expect(coletas[0]).toMatchObject({ lido_em: null, erro: expect.stringContaining("tempo esgotado") });
  });
  it("banco ainda sem a função: troca como antes e marca a busca como lida", async () => {
    const admin = montar({ tabelas: antes(), semFuncao: true });
    expect(await ler(admin, porFilial(100))).toMatchObject({ linhas: 1, erro: null });
    expect(vendas).toEqual([expect.objectContaining({ branch_id: "b1", data: dia(5), venda: 100, coleta_id: "c1" })]);
    expect(coletas[0]).toMatchObject({ lido_em: expect.any(String), linhas: 1, erro: null });
  });
  it("texto no lugar do número é recusado com o motivo; antes virava zero", async () => {
    const admin = montar({ tabelas: antes() });
    expect((await ler(admin, porFilial("erro no relatório"))).erro).toMatch(/não entendi o número "erro no relatório"/);
    expect(vendaDe(dia(5))).toEqual([70]);
    expect((await ler(admin, porFilial("1.234,56"))).erro).toBeNull();
    expect(vendaDe(dia(5))).toEqual([1234.56]);
  });
});

describe("o que falta buscar", () => {
  const pedido = (n: number): PedidoVendasTrier => ({ relatorio: "filiais", de: dia(n), ate: dia(n) });
  it("o que veio e não pôde ser lido conta como não feito; sem movimento e lido contam como feitos", async () => {
    const admin = montar({ tabelas: { vendas_coletas: [{ de: dia(1), ate: dia(1), lido_em: "x" }, { de: dia(2), ate: dia(2), status: "vazio" }, { de: dia(3), ate: dia(3), erro: "leitura: cortado" }, { de: dia(4), ate: dia(4), lido_em: "x", parcial: true }] } });
    expect(await pedidosPendentes(admin, [1, 2, 3, 4].map(pedido))).toEqual([pedido(3), pedido(4)]);
  });
  it("com mais de 1.000 buscas guardadas, nenhum pedido já feito volta", async () => {
    const guardadas = Array.from({ length: 2500 }, (_, i) => ({ id: `c${String(i).padStart(5, "0")}`, de: "2026-10-01", ate: "2026-10-01", relatorio: "grupos", lido_em: "x" }));
    const admin = montar({ tabelas: { vendas_coletas: [...guardadas, { id: "c99999", de: dia(1), ate: dia(1), lido_em: "x" }] } });
    expect(await pedidosPendentes(admin, [{ relatorio: "grupos", de: "2026-10-01", ate: "2026-10-01" }, pedido(1)])).toEqual([]);
  });
  it("nome de relatório que só existe em todo objeto não passa", () => expect(["filiais", "toString", "constructor"].map(ehRelatorioVendas)).toEqual([true, false, false]));
});

describe("Excel que veio e não pôde ser lido", () => {
  const rodar = async () => {
    const r = await rotaTrier(new Request("https://portal.teste/api/cron/vendas-trier", { headers: { authorization: `Bearer ${SEGREDO}` } }));
    return { status: r.status, corpo: await r.json() };
  };
  const doDia21 = () => t.pedidos.filter((p) => p.relatorio === "filiais" && p.de === "2026-12-21");
  /** Só o relatório por filial de ontem está em jogo: o resto do que o robô busca vem sem movimento. */
  const trier = (arquivo: Buffer) => (t.trier = (p) => (p.relatorio === "filiais" && p.de === "2026-12-21" ? { xlsx: arquivo } : { semMovimento: true }));

  it("de madrugada, lê de novo o guardado e, se falhar outra vez, busca no Trier", async () => {
    montar({ tabelas: { vendas_coletas: [{ de: "2026-12-21", ate: "2026-12-21", coletado_em: "2026-12-22T06:30:00Z", erro: "leitura: cortado", arquivo_b64: CORTADO.toString("base64") }] } });
    trier(porFilial(300));
    expect((await rodar()).status).toBe(200);
    expect(doDia21()).toHaveLength(1);
    expect(vendaDe("2026-12-21")).toEqual([300]);
    expect(rodadas).toMatchObject([{ rotina: "vendas-trier", situacao: "ok", detalhes: { ainda_sem_ler: [expect.stringContaining("filiais 2026-12-21")] } }]);
  });
  it("se a segunda leitura der certo, não volta ao Trier", async () => {
    montar({ tabelas: { vendas_coletas: [{ de: "2026-12-21", ate: "2026-12-21", coletado_em: "2026-12-22T06:30:00Z", erro: "leitura: banco fora do ar", arquivo_b64: porFilial(250).toString("base64") }] } });
    trier(porFilial(999));
    await rodar();
    expect(doDia21()).toEqual([]);
    expect(vendaDe("2026-12-21")).toEqual([250]);
  });

  const receita = (extra: Linha) => ({ relatorio: "receita", de: "2026-11-01", ate: "2026-11-30", arquivo_b64: CORTADO.toString("base64"), erro: "leitura: cortado", ...extra });
  const pedeReceita = async (coletadas: string[], agora = AGORA) => (await receitaPendente(montar({ tabelas: { vendas_coletas: coletadas.map((coletado_em) => receita({ coletado_em })) } }), agora)).some((p) => p.relatorio === "receita" && p.de === "2026-11-01");
  it("receita da DRE que não deu para ler: outra busca depois de uma hora, no máximo duas por dia", async () => {
    expect(await pedeReceita(["2026-12-22T13:20:00Z"])).toBe(false); // 40 minutos: ainda vai ser lida de novo
    expect(await pedeReceita(["2026-12-22T13:00:00Z"])).toBe(true);
    expect(await pedeReceita(["2026-12-22T11:00:00Z", "2026-12-22T12:00:00Z"])).toBe(false);
    expect(await pedeReceita(["2026-12-21T11:00:00Z", "2026-12-21T12:00:00Z"])).toBe(true);
  });
  it("e o mesmo Excel ruim volta a ser lido uma vez por hora, não a cada 10 minutos", async () => {
    const ler = async (hora: string, extra: Linha = {}) => (await lerReceitasGuardadas(montar({ tabelas: { vendas_coletas: [receita({ coletado_em: "2026-12-22T12:00:00Z", ...extra })] } }), new Date(`2026-12-22T${hora}:00Z`))).erros.length;
    expect([await ler("14:00"), await ler("14:10"), await ler("14:50")]).toEqual([1, 0, 0]);
    expect(await ler("14:10", { erro: null })).toBe(1); // chegou e a função caiu antes de ler
  });
});

describe("ler de novo o que está guardado", () => {
  const guardada = (n: number, hora: number, venda: number, extra: Linha = {}) => ({ de: dia(n), ate: dia(n), coletado_em: `2026-12-01T${String(hora).padStart(2, "0")}:00:00Z`, arquivo_b64: porFilial(venda).toString("base64"), lido_em: "x", ...extra });

  it("só a última busca de cada dia é lida: parar no meio não deixa número velho valendo", async () => {
    const admin = montar({ tabelas: { vendas_coletas: [guardada(5, 1, 10), guardada(5, 9, 20)], vendas_filial_dia: [{ branch_id: "b1", data: dia(5), venda: 20 }] } });
    const r = await relerColetas(admin, { soNaoLidas: false, prazoMs: 0 }); // o tempo acaba depois da primeira
    expect(r).toMatchObject({ total: 1, lidas: 1, faltam: 0 });
    expect(vendaDe(dia(5))).toEqual([20]);
  });
  it("a que ficou sem ler não entra por cima de outra mais nova já lida", async () => {
    const admin = montar({ tabelas: { vendas_coletas: [guardada(5, 1, 10, { lido_em: null }), guardada(5, 9, 20), guardada(6, 1, 33, { lido_em: null })] } });
    expect(await relerColetas(admin, { soNaoLidas: true, prazoMs: 60_000 })).toMatchObject({ total: 1, lidas: 1 });
    expect([vendaDe(dia(5)), vendaDe(dia(6))]).toEqual([[], [33]]);
  });
  it("vendedores por grupo: vale a que vai até o dia mais adiante do mês", async () => {
    const mes = (ate: string, extra: Linha) => ({ relatorio: "vendedores", de: "2026-11-01", ate, coletado_em: `${ate}T12:00:00Z`, arquivo_b64: CORTADO.toString("base64"), ...extra });
    const admin = montar({ tabelas: { vendas_coletas: [mes("2026-11-20", { lido_em: null }), mes("2026-11-30", { lido_em: "x", arquivo_b64: null })] } });
    expect(await relerColetas(admin, { soNaoLidas: true, prazoMs: 60_000 })).toMatchObject({ total: 0 });
  });
  it("com o tempo curto, cada clique continua de onde o outro parou", async () => {
    montar({ tabelas: { vendas_coletas: [1, 2, 3].map((n) => guardada(n, n, n * 10)) } });
    const fd = new FormData();
    fd.set("todas", "1");
    // o relógio anda 200 s a cada leitura: cabem duas por clique
    const relogio = vi.spyOn(Date, "now");
    let agora = AGORA.getTime();
    relogio.mockImplementation(() => agora);
    const lidos: unknown[] = [];
    const push = trocas.push.bind(trocas);
    trocas.push = (...x) => ((agora += 200_000), lidos.push(...x.map((l) => l.de)), push(...x));
    let estado: EstadoReler = await relerVendas({}, fd);
    expect(estado.ok).toMatch(/2 de 3 busca\(s\) lida\(s\)\. O tempo acabou e faltam 1/);
    estado = await relerVendas(estado, fd);
    expect(estado.ok).toBe("1 de 1 busca(s) lida(s). Pronto.");
    expect(lidos).toEqual([dia(3), dia(2), dia(1)]);
    relogio.mockRestore();
  });
  it("leitura refeita que falha não desmarca o dia que já estava certo", async () => {
    const admin = montar({ tabelas: { vendas_coletas: [guardada(5, 1, 10, { arquivo_b64: CORTADO.toString("base64") })], vendas_filial_dia: [{ branch_id: "b1", data: dia(5), venda: 10 }] } });
    expect((await relerColetas(admin, { soNaoLidas: false, prazoMs: 60_000 })).erros).toHaveLength(1);
    expect(coletas[0]).toMatchObject({ lido_em: "x", erro: expect.stringMatching(/^leitura: /) });
    expect(vendaDe(dia(5))).toEqual([10]);
  });
  it("não conseguir abrir o Excel é erro, e não 'já foi apagado'", async () => {
    const admin = montar({ tabelas: { vendas_coletas: [guardada(5, 1, 10, { lido_em: null })] }, falhar: (c) => (c.colunas === "arquivo_b64" ? "banco fora do ar" : undefined) });
    await expect(relerColetas(admin, { soNaoLidas: true, prazoMs: 60_000 })).rejects.toThrow("banco fora do ar");
    expect(coletas[0].erro).toBeNull();
  });
});

describe("buscar do Trier em várias rodadas", () => {
  const pedido = (forcar: boolean) => {
    const fd = new FormData();
    for (const [k, v] of [["de", dia(1)], ["ate", dia(10)], ["relatorio", "filiais"], ...(forcar ? [["forcar", "1"]] : [])]) fd.append(k, v);
    return fd;
  };
  /** Cada rodada faz 4. */
  const rodada = async (estado: EstadoBuscaVendas, fd: FormData, responde: (p: PedidoVendasTrier) => Partial<RespostaVendasTrier>) => {
    let n = 0;
    t.pedidos = [];
    t.trier = (p) => (++n <= 4 ? responde(p) : null);
    vi.setSystemTime(Date.now() + 1000);
    const r = await buscarVendasAgora(estado, fd);
    for (const c of coletas) c.coletado_em ??= new Date().toISOString();
    return { r, dias: t.pedidos.map((p) => Number(p.de.slice(8))) };
  };
  const jaBuscados = () => Array.from({ length: 10 }, (_, i) => ({ de: dia(i + 1), ate: dia(i + 1), lido_em: "x" }));

  it("'buscar de novo' refaz tudo o que foi pedido, não só o que coube na primeira rodada", async () => {
    montar({ tabelas: { vendas_coletas: jaBuscados() } });
    const certo = () => ({ xlsx: porFilial(500) });
    const a = await rodada({}, pedido(true), certo);
    const b = await rodada(a.r, pedido(true), certo);
    const c = await rodada(b.r, pedido(true), certo);
    expect([a.dias, b.dias, c.dias]).toEqual([[10, 9, 8, 7], [6, 5, 4, 3], [2, 1]]);
    expect([a.r.restantes, b.r.restantes, c.r.restantes]).toEqual([6, 2, 0]);
    expect(c.r.ok).toBe("10 relatório(s) guardado(s) e lido(s). Pronto.");
  });
  it("o que deu erro não volta na mesma busca, e a mensagem final conta o que faltou", async () => {
    montar();
    const responde = (p: PedidoVendasTrier) => (p.de === dia(10) ? { erro: "o Trier não respondeu" } : { xlsx: porFilial(1) });
    const a = await rodada({}, pedido(false), responde);
    const b = await rodada(a.r, pedido(false), responde);
    const c = await rodada(b.r, pedido(false), responde);
    expect([...a.dias, ...b.dias, ...c.dias]).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(c.r).toMatchObject({ ok: "9 relatório(s) guardado(s) e lido(s). Terminou, mas 1 não deu certo: veja abaixo.", avisos: [expect.stringContaining("o Trier não respondeu")] });
  });
  it("mudar o pedido no meio começa outra busca", async () => {
    montar({ tabelas: { vendas_coletas: jaBuscados() } });
    const a = await rodada({}, pedido(true), () => ({ xlsx: porFilial(1) }));
    const outro = pedido(true);
    outro.set("de", dia(9));
    expect((await rodada(a.r, outro, () => ({ xlsx: porFilial(1) }))).dias).toEqual([10, 9]);
  });
});

describe("DRE: valores que não eram do Trier", () => {
  const com = (gravado: Linha, coletadas: Linha[] = []) => (montar({ tabelas: { vendas_coletas: coletadas }, rpc: { dre_receita_trier_gravar: () => ({ linhas: 1, ...gravado }) } }), (t.trier = () => ({ xlsx: RECEITA })));
  const buscar = () => {
    const fd = new FormData();
    for (const [k, v] of [["de", "2026-11-01"], ["ate", "2026-11-30"], ["relatorio", "receita"]]) fd.append(k, v);
    return buscarVendasAgora({}, fd);
  };
  const TROCA = "Venda e custo de 11/2026 na DRE: 3 valores que já estavam lançados (digitados, do Omie ou da planilha) foram trocados pelos do Trier; os de antes estão em Auditoria.";

  it("a busca pela tela diz quantos foram trocados e quantos ficaram; sem a migração 0330, nada muda", async () => {
    com({ trocados: 3, mantidos: 0 });
    expect(await buscar()).toMatchObject({ ok: "1 relatório(s) guardado(s) e lido(s). Pronto.", avisos: [TROCA] });
    com({ trocados: 0, mantidos: 1 });
    expect((await buscar()).avisos).toEqual(["Venda e custo de 11/2026 na DRE: 1 valor digitado ficou como estava."]);
    com({});
    expect((await buscar()).avisos).toEqual([]);
  });
  it("ler de novo o Excel guardado também diz", async () => {
    com({ trocados: 3 }, [{ relatorio: "receita", de: "2026-11-01", ate: "2026-11-30", arquivo_b64: RECEITA.toString("base64") }]);
    expect(await relerVendas({}, new FormData())).toMatchObject({ ok: "1 de 1 busca(s) lida(s). Pronto.", avisos: [TROCA] });
  });
});

describe("registro das rodadas", () => {
  const rodar = async (rota: (r: Request) => Promise<Response>) => {
    const r = await rota(new Request("https://portal.teste/api/cron/x", { headers: { authorization: `Bearer ${SEGREDO}` } }));
    for (const f of t.depois.splice(0)) await f();
    return { status: r.status, corpo: await r.json() };
  };
  it("vendas de hoje: certo, em parte e sem conseguir entrar no Trier", async () => {
    montar();
    t.trier = () => ({ semMovimento: true });
    expect(await rodar(rotaHoje)).toEqual({ status: 202, corpo: { aceito: true } });
    t.trier = (p) => (p.relatorio === "grupos" ? { erro: "o Trier não respondeu" } : { semMovimento: true });
    await rodar(rotaHoje);
    t.entrada = "o Trier recusou o usuário";
    await rodar(rotaHoje);
    expect(rodadas.map((r) => [r.rotina, r.situacao])).toEqual([["vendas-hoje", "ok"], ["vendas-hoje", "parcial"], ["vendas-hoje", "erro"]]);
    expect(rodadas[1].resumo).toMatch(/grupos: o Trier não respondeu/);
    expect(rodadas[2].resumo).toMatch(/recusou o usuário/);
  });
  it("vendas de hoje: valor da DRE trocado na madrugada do dia 1º aparece no resumo da rodada", async () => {
    montar({ rpc: { dre_receita_trier_gravar: () => ({ linhas: 1, trocados: 1 }) } });
    t.trier = (p) => (p.relatorio === "receita" && p.de === "2026-11-01" ? { xlsx: RECEITA } : { semMovimento: true });
    await rodar(rotaHoje);
    expect(rodadas[0]).toMatchObject({ situacao: "ok", resumo: expect.stringMatching(/Venda e custo de 11\/2026 na DRE: 1 valor que já estava lançado .* foi trocado pelo do Trier; o de antes está em Auditoria\.$/) });
  });
  it("vendas fechadas: nenhum relatório ter vindo é erro, e o robô da Vercel recebe 500 quando não entra", async () => {
    montar();
    t.trier = () => ({ erro: "o Trier não respondeu" });
    expect((await rodar(rotaTrier)).status).toBe(200);
    t.entrada = "o Trier recusou o usuário";
    expect(await rodar(rotaTrier)).toEqual({ status: 500, corpo: { erro: "o Trier recusou o usuário" } });
    expect(rodadas.map((r) => r.situacao)).toEqual(["erro", "erro"]);
  });
  it.each([["vendas-hoje", rotaHoje, 503], ["vendas-trier", rotaTrier, 500]])("%s: sem usuário do Trier é pulada; não conseguir ler o usuário é erro", async (_, rota, status) => {
    montar();
    t.credenciais = { usuario: "", senha: "", url: "", origem: null };
    expect((await rodar(rota)).corpo).toEqual({ pulado: expect.stringMatching(/não tem usuário e senha/) });
    t.credenciais = { usuario: "", senha: "", url: "", origem: null, erro: "timeout" };
    expect((await rodar(rota)).status).toBe(status);
    expect(rodadas.map((r) => r.situacao)).toEqual(["pulada", "erro"]);
  });
});
