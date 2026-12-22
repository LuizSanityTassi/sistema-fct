import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ admin: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => estado.admin }));

import { POST } from "@/app/api/whatsapp/agente/route";
import { hashToken } from "@/lib/conciliacao/agentes";

type Resultado = { id: number; ok: boolean; erro?: string };
type Pendente = { id: number; grupo: string; mensagem: string };
type Caderno = { jaEnviado: (id: number) => boolean; anotar: (r: Resultado) => void; resultados: () => Resultado[]; confirmar: (r: Resultado[]) => void };
type Resposta = { ok: boolean; erro?: string; pendentes?: Pendente[] };
type Agente = {
  abrirCaderno: (arquivo: string, portal: string) => Caderno;
  anotarNoLog: (arquivo: string, linha: string, maximo?: number) => void;
  rodada: (o: { caderno: Caderno; corpo: Linha; grupos: () => Promise<Linha[] | null>; perguntar: (corpo: Linha) => Promise<Resposta>; enviar: (p: Pendente) => Promise<unknown>; espera: () => Promise<void>; log: (...p: unknown[]) => void }) => Promise<boolean>;
};

const envio = () => vi.fn<(p: Pendente) => Promise<void>>(async () => {});
const CHAVE = `ag_${"a".repeat(48)}`;
const LOJA = "loja";
const chamado = (p: Linha = {}): Linha => ({ id: "t1", numero: 12, titulo: "Impressora parada", descricao: "Não liga", categoria: "ti", subcategoria: "informatica", prioridade: "normal", branch_id: LOJA, solicitante: "ana", ...p });
const naFila = (p: Linha = {}): Linha => ({ id: 1, ticket_id: "t1", categoria: "ti", grupo_jid: "1@g.us", mensagem: null, criado_em: new Date().toISOString(), enviado_em: null, tentativas: 0, erro: null, reservado_ate: null, ...p });

/** O portal: a rota de verdade sobre o banco falso. */
function portal(o: Opcoes = {}) {
  const tabelas = {
    wpp_agente: [{ id: 1, token_hash: hashToken(CHAVE) }],
    wpp_fila: [naFila()],
    wpp_grupos: [{ jid: "1@g.us", nome: "Grupo da TI", atualizado_em: "2026-01-01T12:00:00.000Z" }] as Linha[],
    tickets: [chamado()],
    branches: [{ id: LOJA, codigo: "F001", nome: "Centro" }],
    profiles: [{ id: "ana", nome: "Ana" }],
    ...o.tabelas,
  };
  /** wpp_reservar_fila (migração 0224): entrega o que falta e reserva por 10 minutos. A de verdade é testada em supabase/tests. */
  const wpp_reservar_fila = () => {
    const livres = tabelas.wpp_fila.filter((f) => !f.enviado_em && Number(f.tentativas) < 8 && (!f.reservado_ate || String(f.reservado_ate) < new Date().toISOString()));
    for (const f of livres) f.reservado_ate = new Date(Date.now() + 600_000).toISOString();
    return structuredClone(livres);
  };
  estado.admin = supabaseFalso({ ...o, tabelas, rpc: { wpp_reservar_fila } });
  const perguntar = async (corpo: Linha) => {
    const r = await POST(new Request("https://portal.teste/api/whatsapp/agente", { method: "POST", headers: { "X-Agente": CHAVE }, body: JSON.stringify({ conectado: true, ...corpo }) }));
    return { status: r.status, ok: r.ok, ...((await r.json()) as { erro?: string; pendentes?: Pendente[] }) };
  };
  return { perguntar, fila: () => tabelas.wpp_fila, grupos: () => tabelas.wpp_grupos };
}

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("agente do WhatsApp no computador do escritório", () => {
  const agente = createRequire(import.meta.url)("../../scripts/agente-whatsapp/envios.js") as Agente;
  let pasta: string;
  beforeEach(() => void (pasta = mkdtempSync(path.join(tmpdir(), "agente-"))));
  afterEach(() => rmSync(pasta, { recursive: true, force: true }));

  /** Liga o agente (o que ele sabe vem do arquivo, como depois de uma queda) e devolve como rodar uma volta. */
  const ligar = (enviar: (p: Pendente) => Promise<unknown>, perguntar: (c: Linha) => Promise<Resposta>, grupos = async (): Promise<Linha[] | null> => null) => {
    const caderno = agente.abrirCaderno(path.join(pasta, "envios.json"), "https://portal.teste");
    return () => agente.rodada({ caderno, corpo: { conectado: true }, grupos, perguntar, enviar, espera: async () => {}, log: () => {} });
  };

  it("cair depois de mandar e antes da volta seguinte não repete a mensagem: ao voltar, ele só confirma", async () => {
    const p = portal();
    const enviar = envio();
    await ligar(enviar, p.perguntar)();
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(p.fila()[0].enviado_em).toBeNull(); // o portal ainda não sabe
    await ligar(enviar, p.perguntar)();
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(p.fila()[0].enviado_em).not.toBeNull();
  });

  it("portal que não anotou o envio ouve de novo, e a mensagem não sai outra vez mesmo se ele pedir", async () => {
    const enviar = envio();
    const ouvidos: unknown[] = [];
    const respostas: Resposta[] = [{ ok: true, pendentes: [{ id: 1, grupo: "1@g.us", mensagem: "Oi" }] }, { ok: false, erro: "banco fora do ar" }, { ok: true, pendentes: [{ id: 1, grupo: "1@g.us", mensagem: "Oi" }] }, { ok: true, pendentes: [] }];
    const volta = ligar(enviar, async (c) => (ouvidos.push(c.resultados), respostas.shift()!));
    for (let i = 0; i < 4; i++) await volta();
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(ouvidos).toEqual([[], [{ id: 1, ok: true }], [{ id: 1, ok: true }], [{ id: 1, ok: true }]]);
  });

  it("envio que falhou vai com o motivo e pode ser tentado de novo", async () => {
    const p = portal();
    const enviar = envio().mockRejectedValueOnce(new Error("fora do grupo"));
    const volta = ligar(enviar, p.perguntar);
    await volta();
    await volta();
    expect(p.fila()[0]).toMatchObject({ tentativas: 1, erro: "fora do grupo", enviado_em: null });
    expect(enviar).toHaveBeenCalledTimes(1); // espera 1 minuto antes de tentar de novo
    p.fila()[0].reservado_ate = null;
    await volta();
    await volta();
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(p.fila()[0].enviado_em).not.toBeNull();
  });

  it("sem a lista de grupos do WhatsApp, o agente continua falando com o portal e mandando", async () => {
    const p = portal();
    const enviar = envio();
    await ligar(enviar, p.perguntar, () => Promise.reject(new Error("rate-overlimit")))();
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("arquivo estragado não trava o agente, e o de outro portal não vale", async () => {
    writeFileSync(path.join(pasta, "envios.json"), "{estragado");
    const outro = agente.abrirCaderno(path.join(pasta, "envios.json"), "https://outro.teste");
    outro.anotar({ id: 1, ok: true });
    expect(outro.jaEnviado(1)).toBe(true);
    expect(agente.abrirCaderno(path.join(pasta, "envios.json"), "https://portal.teste").jaEnviado(1)).toBe(false);
  });

  it("o registro (agente.log) não cresce sem limite", () => {
    const log = path.join(pasta, "agente.log");
    for (let i = 0; i < 100; i++) agente.anotarNoLog(log, `linha ${i}`, 200);
    expect(statSync(log).size).toBeLessThan(300);
    expect(readFileSync(log, "utf8")).toContain("linha 99");
  });
});

describe("rota que fala com o agente", () => {
  it("sem conseguir anotar o envio, responde erro e não entrega mais nada", async () => {
    const p = portal({ falhar: (c) => (c.tabela === "wpp_fila" && c.operacao === "alterar" ? "timeout" : undefined) });
    expect(await p.perguntar({ resultados: [{ id: 1, ok: true }] })).toMatchObject({ status: 500, erro: expect.any(String) });
    expect((await p.perguntar({ resultados: [{ id: 1, ok: true }] })).pendentes).toBeUndefined();
  });

  it("resultado repetido não muda o que já foi anotado", async () => {
    const p = portal();
    await p.perguntar({ resultados: [{ id: 1, ok: true }] });
    const quando = p.fila()[0].enviado_em;
    expect(await p.perguntar({ resultados: [{ id: 1, ok: false, erro: "atrasado" }] })).toMatchObject({ status: 200, pendentes: [] });
    expect(p.fila()[0]).toMatchObject({ enviado_em: quando, tentativas: 0, erro: null });
  });

  it("falha do banco na conferência da chave não diz que a chave está errada", async () => {
    const p = portal({ falhar: (c) => (c.tabela === "wpp_agente" ? "timeout" : undefined) });
    expect(await p.perguntar({})).toMatchObject({ status: 503 });
  });

  it("falha ao montar um aviso deixa o chamado na fila; só o chamado apagado sai dela", async () => {
    const tabelas = { wpp_fila: [naFila(), naFila({ id: 2, ticket_id: null, mensagem: "Teste" }), naFila({ id: 3, ticket_id: "apagado" })] };
    for (const tabela of ["tickets", "branches", "profiles"]) {
      const p = portal({ tabelas: structuredClone(tabelas), falhar: (c) => (c.tabela === tabela ? "timeout" : undefined) });
      expect((await p.perguntar({})).pendentes?.map((x) => x.id), tabela).toEqual([2]);
      expect(p.fila()[0], tabela).toMatchObject({ tentativas: 0, erro: null });
    }
    const p = portal({ tabelas });
    expect((await p.perguntar({})).pendentes?.map((x) => x.id)).toEqual([1, 2]);
    expect(p.fila()[2]).toMatchObject({ tentativas: 8, erro: "chamado não encontrado" });
  });

  it("a lista de grupos só perde os antigos depois de receber os novos", async () => {
    const p = portal({ falhar: (c) => (c.tabela === "wpp_grupos" && c.operacao === "gravar" ? "timeout" : undefined) });
    expect(await p.perguntar({ grupos: [{ jid: "2@g.us", nome: "Compras" }] })).toMatchObject({ status: 200 });
    expect(p.grupos().map((g) => g.jid)).toEqual(["1@g.us"]);
    const q = portal();
    await q.perguntar({ grupos: [{ jid: "2@g.us", nome: "Compras" }] });
    expect(q.grupos().map((g) => g.jid)).toEqual(["2@g.us"]);
  });
});
