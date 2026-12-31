import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

import { importarDiaBunker } from "@/lib/crm/bunker-api";

type Cliente = Parameters<typeof importarDiaBunker>[0];
const DIA = "2026-11-24";
const MINUTO = 60_000;
const nada = () => undefined;

const venda = (i: number) => ({
  COD_VENDA: i, COD_UNIVEND: 10, NOM_FANTASI: "FCT F001", COD_VENDEDOR: 7, COD_AVULSO: i % 2 ? 2 : 1, VAL_TOTVENDA: "10.00", VAL_RESGATE: 0, VAL_CREDITO: 0, COD_CLIENTE: i,
  ITENS: [{ COD_PRODUTO: 1, DES_PRODUTO: "PRODUTO DE TESTE", QTD_PRODUTO: 1, VAL_UNITARIO: 10, VAL_DESCONTO: 0, VAL_LIQUIDO: 10, VAL_TOTITEM: 10 }],
});

/** API de mentira: anuncia `total` e entrega, em cada passada pelo dia, só as vendas que `entrega` deixar passar. */
function api({ total, entrega = () => true, demora = 0 }: { total: number; entrega?: (venda: number, volta: number) => boolean; demora?: number }) {
  let volta = 0;
  const pedidos: number[] = [];
  vi.stubGlobal("fetch", async (_url: string, o: { body: string }) => {
    const n = Number(JSON.parse(o.body).proximaPagina);
    pedidos.push(n);
    if (n === 1) volta++;
    if (demora) vi.setSystemTime(Date.now() + demora);
    const daPagina = Array.from({ length: 100 }, (_, i) => (n - 1) * 100 + i + 1).filter((i) => i <= total);
    return Response.json({ coderro: 200, quantidaregistrototal: total, paginacao: n * 100 < total ? "TRUE" : "FALSE", Vendas: daPagina.filter((i) => entrega(i, volta)).map(venda) });
  });
  return pedidos;
}

function banco({ gravadas = 0, trier = 5000, cesta = true, ...o }: { gravadas?: number; trier?: number; cesta?: boolean } & Opcoes = {}) {
  const lotes: { inicio: boolean; vendas: number }[] = [];
  const importacoes: Linha[] = [];
  const s = supabaseFalso({
    ...o,
    tabelas: {
      vendas_filial_dia: [{ data: DIA, atendimentos: trier }],
      crm_fidelizacao_dia: gravadas ? [{ data: DIA, cod_univend: 10, vendedor_bunker: 7, qtd_vendas: gravadas }] : [],
      crm_importacoes: importacoes,
    },
    rpc: {
      crm_vendedores_bunker: () => [],
      crm_cesta_ligada: () => cesta,
      crm_religar_vendedores: () => 0,
      crm_importar: (a) => {
        importacoes.push({ id: "imp-1", dias: a.p_dias, linhas: (a.p_linhas as Linha[]).length, resumo: { ...(a.p_resumo as object), substituiu: { [DIA]: { vendas: gravadas } } } });
        return "imp-1";
      },
      crm_cesta_gravar: (a) => {
        lotes.push({ inicio: a.p_inicio as boolean, vendas: (a.p_vendas as Linha[]).length });
        return { gravado: true, vendas: (a.p_vendas as Linha[]).length, itens: (a.p_vendas as Linha[]).length };
      },
      ...o.rpc,
    },
  });
  return { cliente: s as unknown as Cliente, lotes, resumo: () => importacoes[0]?.resumo as Record<string, unknown> | undefined };
}

/** Roda até o fim adiantando o relógio (as esperas entre tentativas não gastam tempo de verdade). */
async function correr<T>(p: Promise<T>): Promise<T> {
  let fim = false;
  void p.then(() => (fim = true), () => (fim = true));
  while (!fim) await vi.advanceTimersByTimeAsync(500);
  return p;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: new Date("2026-12-22T10:00:00Z") });
  vi.spyOn(console, "error").mockImplementation(nada);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("CRM do Bunker: vendedor com código novo", () => {
  it("chama a ligação com o Trier só quando veio vendedor sem código, e a falha dela não perde o dia", async () => {
    const religar = vi.fn(() => 1);
    api({ total: 5000 });
    const novo = await correr(importarDiaBunker(banco({ rpc: { crm_religar_vendedores: religar } }).cliente, "chave", DIA, "teste"));
    expect(novo).toMatchObject({ ok: true, mensagem: expect.stringContaining("1 vendedor(es) ligado(s) ao código do Trier") });
    const conhecido = banco({ rpc: { crm_religar_vendedores: religar, crm_vendedores_bunker: () => [{ vendedor_bunker: 7, vendedor_codigo: "70", vendedor_nome: "SETE" }] } });
    await correr(importarDiaBunker(conhecido.cliente, "chave", DIA, "teste"));
    expect(religar).toHaveBeenCalledTimes(1);
    const falha = banco({ falhar: (c) => (c.tabela.includes("crm_religar_vendedores") ? "fora do ar" : undefined) });
    expect(await correr(importarDiaBunker(falha.cliente, "chave", DIA, "teste"))).toMatchObject({ ok: true, mensagem: expect.stringContaining("não consegui ligar os vendedores novos") });
  });
});

describe("CRM do Bunker: dia que não veio inteiro", () => {
  it("dia completo: grava uma vez, sem marca, com o resultado da cesta na mesma importação", async () => {
    api({ total: 2500 });
    const b = banco({ trier: 2600 });
    const r = await correr(importarDiaBunker(b.cliente, "chave", DIA, "Teste"));
    expect(r).toMatchObject({ ok: true, vendas: 2500 });
    expect(r.incompleto).toBeFalsy();
    expect(b.lotes).toEqual([{ inicio: true, vendas: 1000 }, { inicio: false, vendas: 1000 }, { inicio: false, vendas: 500 }]);
    expect(b.resumo()).toMatchObject({ origem: "api", incompleto: false, cesta: { situacao: "completa", esperadas: 2500, gravadas: 2500 }, substituiu: { [DIA]: { vendas: 0 } } });
  });

  it("a API anuncia 5.000, entrega 4.000 e continua assim: grava com a marca de incompleto", async () => {
    const pedidos = api({ total: 5000, entrega: (v) => v <= 4000 });
    const b = banco();
    const r = await correr(importarDiaBunker(b.cliente, "chave", DIA, "Teste"));
    expect(pedidos.filter((n) => n === 1)).toHaveLength(2); // tentou de novo antes de aceitar
    expect(r).toMatchObject({ ok: true, incompleto: true, vendas: 4000 });
    expect(r.mensagem).toContain("anunciou 5.000 vendas e entregou 4.000");
    expect(b.resumo()).toMatchObject({ incompleto: true, anunciadas: 5000, lidas: 4000 });
    expect(String(b.resumo()!.motivo)).toContain("5.000");
  });

  it("o que faltou na primeira passada e veio na segunda completa o dia, sem contar venda duas vezes", async () => {
    api({ total: 5000, entrega: (v, volta) => volta > 1 || v <= 4000 || v > 4100 });
    const b = banco();
    const r = await correr(importarDiaBunker(b.cliente, "chave", DIA, "Teste"));
    expect(r).toMatchObject({ ok: true, vendas: 5000 });
    expect(r.incompleto).toBeFalsy();
    expect(b.resumo()).toMatchObject({ incompleto: false, lidas: 5000 });
  });

  it("dia incompleto não troca o que já estava gravado com mais vendas", async () => {
    api({ total: 5000, entrega: (v) => v <= 4000 });
    const b = banco({ gravadas: 4990 });
    const r = await correr(importarDiaBunker(b.cliente, "chave", DIA, "Teste"));
    expect(r).toMatchObject({ ok: false });
    expect(r.mensagem).toContain("4.990");
    expect(b.resumo()).toBeUndefined();
    expect(b.lotes).toEqual([]);
  });
});

describe("CRM do Bunker: cesta do dia", () => {
  it("erro que não passa no segundo lote: fica anotado na importação e o dia não conta como inteiro", async () => {
    api({ total: 5000 });
    let n = 0;
    const b = banco({ falhar: (c) => (c.tabela === "rpc:crm_cesta_gravar" && ++n >= 2 ? "canceling statement due to statement timeout" : undefined) });
    const r = await correr(importarDiaBunker(b.cliente, "chave", DIA, "Teste"));
    expect(r).toMatchObject({ ok: true, incompleto: true });
    expect(r.mensagem).toContain("1.000 de 5.000");
    expect(r.mensagem).not.toContain("statement timeout");
    expect(b.resumo()).toMatchObject({ origem: "api", incompleto: true, cesta: { situacao: "incompleta", esperadas: 5000, gravadas: 1000 }, substituiu: { [DIA]: { vendas: 0 } } });
  });

  it("erro passageiro num lote: tenta o mesmo lote de novo e termina inteira", async () => {
    api({ total: 2500 });
    let n = 0;
    const b = banco({ trier: 2500, falhar: (c) => (c.tabela === "rpc:crm_cesta_gravar" && ++n === 2 ? "connection reset" : undefined) });
    const r = await correr(importarDiaBunker(b.cliente, "chave", DIA, "Teste"));
    expect(r.incompleto).toBeFalsy();
    expect(b.lotes.map((l) => l.vendas)).toEqual([1000, 1000, 1000, 500]);
    expect(b.resumo()).toMatchObject({ incompleto: false, cesta: { situacao: "completa" } });
  });

  it("se cair no meio da cesta, a importação já está marcada", async () => {
    api({ total: 2500 });
    const b = banco({ trier: 2500, rpc: { crm_cesta_gravar: () => { throw new Error("função cortada"); } } });
    await correr(importarDiaBunker(b.cliente, "chave", DIA, "Teste").catch(nada));
    expect(b.resumo()).toMatchObject({ incompleto: true });
  });

  it("não conseguir saber se a cesta está ligada não vira cesta desligada", async () => {
    api({ total: 2500 });
    const b = banco({ falhar: (c) => (c.tabela === "rpc:crm_cesta_ligada" ? "falhou" : undefined) });
    const r = await correr(importarDiaBunker(b.cliente, "chave", DIA, "Teste"));
    expect(r.ok).toBe(false);
    expect(b.resumo()).toBeUndefined();
  });

  it("cesta desligada: o dia é inteiro sem ela", async () => {
    api({ total: 2500 });
    const b = banco({ trier: 2500, cesta: false });
    const r = await correr(importarDiaBunker(b.cliente, "chave", DIA, "Teste"));
    expect(r).toMatchObject({ ok: true });
    expect(r.incompleto).toBeFalsy();
    expect(b.lotes).toEqual([]);
  });
});

describe("CRM do Bunker: prazo", () => {
  it("dia que não cabe no tempo para no prazo, não grava nada e diz até onde foi", async () => {
    const pedidos = api({ total: 6000, demora: 20_000 });
    const b = banco();
    const comeco = Date.now();
    const r = await correr(importarDiaBunker(b.cliente, "chave", DIA, "Teste", comeco + 4 * MINUTO));
    expect(Date.now() - comeco).toBeLessThan(4 * MINUTO + 30_000);
    expect(pedidos.length).toBeLessThan(15);
    expect(r.ok).toBe(false);
    expect(r.mensagem).toMatch(/não deu tempo/i);
    expect(r.mensagem).toContain("6.000");
    expect(b.resumo()).toBeUndefined();
  });

  it("sem tempo para a segunda passada, fica com o que veio na primeira, marcado", async () => {
    api({ total: 5000, entrega: (v) => v <= 4000, demora: 4_000 });
    const b = banco();
    const r = await correr(importarDiaBunker(b.cliente, "chave", DIA, "Teste", Date.now() + 4 * MINUTO));
    expect(r).toMatchObject({ ok: true, incompleto: true, vendas: 4000 });
  });

  it("consulta que não responde: a mensagem é para gente", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    const r = await correr(importarDiaBunker(banco().cliente, "chave", DIA, "Teste"));
    expect(r.ok).toBe(false);
    expect(r.mensagem).toMatch(/demorou/);
    expect(r.mensagem).not.toMatch(/aborted/);
  });
});
