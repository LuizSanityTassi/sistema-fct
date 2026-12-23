// Aviso de banco, CNPJ e fornecedor novo: continua em todas as conciliações e trava o envio à Omie até alguém conferir e liberar.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppRole } from "@/lib/roles";
import type { Database } from "@/lib/supabase/types";
import { bancoDda, barraDe, boleto, conteudo, EU, FAIXA, formulario, titulo, type BoletoTeste } from "./dda-apoio";

const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/conciliacao/leitores", async () => (await import("./dda-apoio")).leitoresFalsos);
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));

import { desfazerLiberacao, liberarAviso } from "@/app/(app)/conciliacao/actions";
import { avisosDoBoleto, SEM_DECISOES } from "@/lib/conciliacao/anomalias";
import { decisoesDeAviso } from "@/lib/conciliacao/historico";
import { contasAEnviar, contasDaConciliacao, validarEnvio } from "@/lib/conciliacao/omie-envio";
import { executarConciliacao } from "@/lib/conciliacao/servico";

const FILIAIS = { porFilial: new Map(), porCnpj: new Map([301, 302, 303].map((f) => [`77000000${String(f).padStart(4, "0")}00`, f])), codigos: [301, 302, 303] };
type Banco = ReturnType<typeof bancoDda>;
type Dados = { anomalias?: string[] };
const cliente = (b: Banco) => b as unknown as SupabaseClient<Database>;

function preparar(o: Parameters<typeof bancoDda>[0] = {}, pessoa: { papel?: AppRole; bloqueios?: string[] } = {}) {
  const perfil = { id: EU, nome: "Pessoa de teste", papel: pessoa.papel ?? "financeiro", branch_id: null, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: pessoa.bloqueios ?? [] };
  const b = bancoDda({ ...o, tabelas: { ...o?.tabelas, profiles: [perfil] }, unicos: { conc_avisos_liberados: [["raiz", "tipo", "valor", "desfeito_em"]] } });
  banco.atual = b;
  return b;
}

let rodadas = 0;
async function conciliar(b: Banco) {
  const { id: nome } = await executarConciliacao(cliente(b), EU, FAIXA, { filiais: FILIAIS });
  // o banco falso chama de "novo-1": as ações só aceitam um id de verdade
  const id = `00000000-0000-4000-8000-${String(++rodadas).padStart(12, "0")}`;
  const conc = b.tabelas.conc_conciliacoes.find((c) => c.id === nome)!;
  conc.id = id;
  for (const i of b.tabelas.conc_itens) if (i.conciliacao_id === nome) i.conciliacao_id = id;
  const { anomalias, anomaliasGraves } = conc.resumo as Record<string, number>;
  const item = (n: number) => b.tabelas.conc_itens.find((i) => i.conciliacao_id === id && String(i.barra).endsWith(String(n).padStart(41, "0")))!;
  return { id, resumo: { anomalias, anomaliasGraves }, chave: (n: number) => String(item(n).chave), avisos: (n: number) => ((item(n).dados as Dados | null)?.anomalias ?? []).join(" · ") };
}
type Rodada = Awaited<ReturnType<typeof conciliar>>;

/** Seis boletos de costume (banco 341) e mais o que o teste quiser. O título do Trier só existe para a faixa não ficar vazia. */
function arquivos(...extras: BoletoTeste[]) {
  conteudo.boletos = [...[1, 2, 3, 4, 5, 6].map((n) => boleto({ n, valor: 100 + n })), ...extras.map(boleto)];
  conteudo.titulos = [titulo({ doc: "900/1", forn: "OUTRO QUALQUER", valor: 9999 })];
}
const SUSPEITO: BoletoTeste = { n: 50, banco: "237" };
const BANCO_NOVO = /banco diferente do habitual \(antes: 341; agora: 237\)/;
const liberar = (r: Rodada, n: number, tipo: string, extra: Record<string, string> = {}) => liberarAviso(formulario({ conciliacao: r.id, chave: r.chave(n), tipo, ...extra }));
const travadas = async (b: Banco, r: Rodada, n: number) => {
  const v = validarEnvio(await contasDaConciliacao(cliente(b), r.id, [r.chave(n)]), "planilha");
  return v.grave.flatMap((g) => g.motivos).filter((m) => m.startsWith("fora do padrão"));
};

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("aviso de banco, CNPJ e fornecedor novo", () => {
  it("o aviso de banco diferente continua na 2ª e na 3ª conciliação, e o envio à Omie continua travado", async () => {
    const b = preparar();
    arquivos();
    await conciliar(b);
    arquivos(SUSPEITO);
    for (const rodada of ["1ª", "2ª", "3ª"]) {
      const r = await conciliar(b);
      expect(r.avisos(50), `${rodada} vez que o boleto aparece`).toMatch(BANCO_NOVO);
      expect(await travadas(b, r, 50), `${rodada} vez que o boleto aparece`).toEqual([expect.stringMatching(BANCO_NOVO)]);
      expect((await contasAEnviar(cliente(b), r.id, "so_dda")).find((c) => c.chave === r.chave(50))?.anomalias).toEqual([expect.stringMatching(BANCO_NOVO)]);
      expect(r.avisos(1), "boleto de sempre não ganha aviso").toBe("");
      expect(r.resumo).toEqual({ anomalias: 1, anomaliasGraves: 1 });
    }
  });

  it("liberado, para de avisar e de travar na hora e nas próximas; desfeito, volta a travar na hora e a avisar", async () => {
    const b = preparar();
    arquivos();
    await conciliar(b);
    arquivos(SUSPEITO);
    const r1 = await conciliar(b);
    expect(await liberar(r1, 50, "banco", { observacao: "  por telefone  " })).toEqual({ ok: "Banco liberado para este fornecedor." });
    expect(b.tabelas.conc_avisos_liberados).toEqual([expect.objectContaining({ raiz: "10000001", tipo: "banco", valor: "237", liberado_por: EU, observacao: "por telefone", chave: r1.chave(50), conciliacao_id: r1.id })]);
    expect(b.gravacoes.filter((g) => g.tabela === "audit_logs").at(-1)?.valores[0]).toMatchObject({ acao: "criar", entidade: "conc_avisos_liberados", valor_novo: { tipo: "banco", valor: "237" } });
    expect(await travadas(b, r1, 50), "a conciliação aberta destrava sem conciliar de novo").toEqual([]);

    arquivos(SUSPEITO, { n: 51, banco: "237" }, { n: 52, banco: "001" });
    const r2 = await conciliar(b);
    expect([r2.avisos(50), r2.avisos(51)]).toEqual(["", ""]);
    expect(r2.avisos(52), "liberar um banco não libera outro").toMatch(/agora: 001/);
    expect(await liberar(r2, 50, "banco")).toEqual({ erro: "Este boleto não tem mais esse aviso. Atualize a página." });

    const id = "00000000-0000-4000-8000-00000000f001";
    b.tabelas.conc_avisos_liberados[0].id = id;
    expect(await desfazerLiberacao(formulario({ id }))).toEqual({ ok: expect.stringContaining("O aviso volta a valer") });
    expect(b.tabelas.conc_avisos_liberados[0]).toMatchObject({ desfeito_por: EU, desfeito_em: expect.any(String), liberado_por: EU });
    expect(await travadas(b, r2, 50), "a conciliação feita enquanto estava liberado também volta a travar").toEqual([expect.stringMatching(/banco diferente do habitual/)]);
    expect(await desfazerLiberacao(formulario({ id })), "clicar de novo não faz nada").toEqual({ erro: "Esta liberação já tinha sido desfeita. Atualize a página." });
    const r3 = await conciliar(b);
    expect(r3.avisos(50)).toMatch(BANCO_NOVO);
    expect(r3.avisos(51)).toMatch(BANCO_NOVO);
    expect(await liberar(r3, 50, "banco"), "dá para liberar de novo").toEqual({ ok: "Banco liberado para este fornecedor." });
    expect((await conciliar(b)).avisos(50)).toBe("");
  });

  it("CNPJ e fornecedor novos avisam até liberar, sem travar o envio (como já era)", async () => {
    const b = preparar();
    arquivos();
    await conciliar(b);
    arquivos({ n: 60, cnpj: "10000001000999" }, { n: 70, cnpj: "20000002000101", nome: "FORNECEDOR DOIS LTDA" });
    let r!: Rodada;
    for (const rodada of ["1ª", "2ª", "3ª"]) {
      r = await conciliar(b);
      expect(r.avisos(60), rodada).toMatch(/CNPJ do beneficiário novo para este fornecedor/);
      expect(r.avisos(70), rodada).toMatch(/Fornecedor novo/);
      expect([...(await travadas(b, r, 60)), ...(await travadas(b, r, 70))], rodada).toEqual([]);
    }
    expect(await liberar(r, 60, "cnpj")).toEqual({ ok: "CNPJ liberado para este fornecedor." });
    expect(await liberar(r, 70, "fornecedor")).toEqual({ ok: "Fornecedor liberado." });
    r = await conciliar(b);
    expect([r.avisos(60), r.avisos(70)]).toEqual(["", ""]);
  });

  it("fornecedor antigo segue sem aviso, com um banco ou com dois", async () => {
    const b = preparar();
    arquivos({ n: 7, banco: "001" }, { n: 8, banco: "001" });
    await conciliar(b);
    arquivos({ n: 7, banco: "001" }, { n: 8, banco: "001" }, { n: 9 }, { n: 10, banco: "001" });
    const r = await conciliar(b);
    expect([1, 7, 8, 9, 10].map(r.avisos)).toEqual(["", "", "", "", ""]);
    expect(r.resumo).toEqual({ anomalias: 0, anomaliasGraves: 0 });
  });

  it.each([
    [1999, ""],
    [2000, "Valor EXTREMAMENTE acima"],
  ])("os limites de valor continuam os mesmos: 20 boletos de R$ 100 a R$ 119 e um de %d", async (valor, aviso) => {
    const b = preparar();
    conteudo.boletos = Array.from({ length: 20 }, (_, i) => boleto({ n: i + 1, valor: 100 + i }));
    conteudo.titulos = [titulo({ doc: "900/1", forn: "OUTRO QUALQUER", valor: 9999 })];
    await conciliar(b);
    conteudo.boletos = [...conteudo.boletos, boleto({ n: 80, valor })];
    for (const rodada of ["1ª", "2ª", "3ª"]) {
      const avisos = (await conciliar(b)).avisos(80);
      if (aviso) expect(avisos, rodada).toContain(aviso);
      else expect(avisos, rodada).toBe("");
    }
  });
});

describe("quem libera e o que acontece quando algo falha", () => {
  const pronto = async (pessoa: Parameters<typeof preparar>[1], o: Parameters<typeof bancoDda>[0] = {}) => {
    const b = preparar(o, pessoa);
    arquivos();
    await conciliar(b);
    arquivos(SUSPEITO);
    return { b, r: await conciliar(b) };
  };

  it.each([["contador"], ["gerente"], ["rh"], ["compras"], ["usuario"]] as AppRole[][])("%s não libera nem desfaz", async (papel) => {
    const { b, r } = await pronto({ papel });
    expect(await liberar(r, 50, "banco")).toEqual({ erro: "Você não tem permissão para fazer isso." });
    expect(await desfazerLiberacao(formulario({ id: EU }))).toEqual({ erro: "Você não tem permissão para fazer isso." });
    expect(b.tabelas.conc_avisos_liberados ?? []).toEqual([]);
  });

  it("com o módulo DDA x Trier bloqueado, nem o administrador libera", async () => {
    const { b, r } = await pronto({ papel: "admin", bloqueios: ["DDA x Trier"] });
    expect(await liberar(r, 50, "banco")).toEqual({ erro: "Você não tem permissão para fazer isso." });
    expect(b.tabelas.conc_avisos_liberados ?? []).toEqual([]);
  });

  it("o que se libera vem do boleto gravado: tipo que ele não tem, chave de outro ou pedido torto são recusados", async () => {
    const { b, r } = await pronto({});
    const naoTem = { erro: "Este boleto não tem mais esse aviso. Atualize a página." };
    expect(await liberar(r, 50, "cnpj")).toEqual(naoTem);
    expect(await liberar(r, 1, "banco")).toEqual(naoTem);
    expect(await liberarAviso(formulario({ conciliacao: r.id, chave: "DDAinventada|301", tipo: "banco" }))).toEqual(naoTem);
    const torto = { erro: "Não encontrei este aviso. Atualize a página e tente de novo." };
    expect(await liberar(r, 50, "qualquer")).toEqual(torto);
    expect(await liberarAviso(formulario({ conciliacao: "1; x", chave: r.chave(50), tipo: "banco" }))).toEqual(torto);
    expect(b.tabelas.conc_avisos_liberados ?? []).toEqual([]);
  });

  it("dois cliques liberam uma vez só", async () => {
    const { b, r } = await pronto({});
    await liberar(r, 50, "banco");
    expect(await liberar(r, 50, "banco")).toEqual({ ok: "Já estava liberado." });
    expect(b.tabelas.conc_avisos_liberados).toHaveLength(1);
  });

  it("sem a migração, a conciliação segue como antes e a tela diz que a liberação ainda não existe", async () => {
    const { b, r } = await pronto({}, { semFuncao: ["conc_fornecedor_habitos"], semTabela: ["conc_avisos_liberados"] });
    expect(r.avisos(50), "na primeira vez avisa").toMatch(BANCO_NOVO);
    expect((await conciliar(b)).avisos(50), "e na segunda o histórico antigo já conta o próprio boleto").toBe("");
    expect(await liberar(r, 50, "banco")).toEqual({ erro: expect.stringContaining("falta aplicar uma atualização no banco de dados") });
    expect(await decisoesDeAviso(cliente(b))).toBeNull();
    expect(await travadas(b, r, 50)).toEqual([expect.stringMatching(BANCO_NOVO)]);
  });

  it("histórico que não deu para ler para a conciliação, em vez de dizer que nenhum boleto está fora do padrão", async () => {
    const b = preparar({
      rpc: {
        conc_fornecedor_habitos: () => {
          throw new Error("caiu");
        },
      },
    });
    arquivos();
    await expect(conciliar(b)).rejects.toThrow();
    expect(b.tabelas.conc_conciliacoes ?? []).toEqual([]);
  });

  it("liberações que não deu para ler param o envio, em vez de passar sem conferir", async () => {
    const { b, r } = await pronto({}, { falhar: (c) => (c.tabela === "conc_avisos_liberados" && c.operacao === "ler" ? "fora do ar" : undefined) });
    await expect(contasDaConciliacao(cliente(b), r.id, [r.chave(50)])).rejects.toThrow("Não consegui conferir os avisos liberados");
    expect(await liberar(r, 50, "banco")).toEqual({ erro: "Não consegui ler este boleto agora. Tente de novo." });
  });
});

describe("o que a tela mostra", () => {
  const item = { barra: barraDe(50, "237"), cnpj: "10.000.001/0001-01" };
  const texto = "Boleto emitido por banco diferente do habitual (antes: 341; agora: 237)";

  it("aviso liberado traz quem liberou; os de valor não dá para liberar", () => {
    const liberacao = { id: "l1", raiz: "10000001", tipo: "banco" as const, valor: "237", observacao: null, liberado_em: "2026-12-22T12:00:00Z", quem: "Ana" };
    const r = avisosDoBoleto([texto, "Valor muito acima do histórico"], item, { liberados: new Map([["10000001|banco|237", liberacao]]), desfeitos: new Set() });
    expect(r).toEqual([
      { texto, tipo: "banco", liberacao },
      { texto: "Valor muito acima do histórico", tipo: null, liberacao: null },
    ]);
  });

  it("boleto sem aviso, sem código de barras ou sem CNPJ não quebra", () => {
    expect(avisosDoBoleto(undefined, item, SEM_DECISOES)).toEqual([]);
    expect(avisosDoBoleto([texto], { barra: null, cnpj: null }, SEM_DECISOES)).toEqual([{ texto, tipo: "banco", liberacao: null }]);
  });
});
