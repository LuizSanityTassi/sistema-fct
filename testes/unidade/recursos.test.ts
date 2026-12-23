import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ banco: null as unknown, papel: "admin" }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("@/lib/auth/session", () => ({
  SEM_PERMISSAO: "sem permissão",
  sessaoPara: async (_rota: string, papeis: string[]) => (papeis.includes(estado.papel) ? { id: "00000000-0000-4000-8000-000000000001", papel: estado.papel, bloqueios: [] } : null),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { mudarRecurso } from "@/app/(app)/configuracoes/recursos/actions";
import { carregarRecursos, recursoLigado } from "@/lib/data/recursos";

const usar = (o: Opcoes = {}) => {
  const falso = supabaseFalso({ tabelas: { sistema_config: [], audit_logs: [], branches: [{ id: "loja-1", codigo: "F001" }, { id: "loja-2", codigo: "F002" }] }, ...o });
  estado.banco = falso;
  return falso;
};
const pedido = (recurso: string, situacao: string, extra: Record<string, string | string[]> = {}) => {
  const fd = new FormData();
  fd.set("recurso", recurso);
  fd.set("situacao", situacao);
  fd.set("visto", "desligado");
  for (const [k, v] of Object.entries(extra)) for (const x of [v].flat()) fd.append(k, x);
  return fd;
};

describe("recursos que esperam decisão", () => {
  beforeEach(() => {
    estado.papel = "admin";
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("ligar grava a chave e registra na auditoria", async () => {
    const t = usar();
    expect(await mudarRecurso(pedido("ponto_aprovar_leitor", "ligado"))).toBeUndefined();
    expect(t.gravacoes.map((g) => g.tabela)).toEqual(["sistema_config", "audit_logs"]);
    expect(t.gravacoes[0].valores[0]).toMatchObject({ chave: "recurso_ponto_aprovar_leitor", valor: { ligado: true } });
  });

  it("quem não é administrador não muda nada, nem recurso que não existe", async () => {
    const t = usar();
    expect((await mudarRecurso(pedido("inventado", "ligado")))?.erro).toBeTruthy();
    estado.papel = "financeiro";
    expect((await mudarRecurso(pedido("ponto_aprovar_leitor", "ligado")))?.erro).toBe("sem permissão");
    expect(t.gravacoes).toEqual([]);
  });

  it("teste vale só nas filiais escolhidas e não conta como ligado para todos", async () => {
    const t = usar();
    expect((await mudarRecurso(pedido("ponto_aprovar_leitor", "teste")))?.erro).toContain("ao menos uma filial");
    expect((await mudarRecurso(pedido("ponto_aprovar_leitor", "teste", { filial: "nao-existe" })))?.erro).toContain("Filial não encontrada");
    expect((await mudarRecurso(pedido("ponto_espelho_congelado", "teste", { filial: "loja-1", aprovado_por: "Pessoa", motivo: "teste" })))?.erro).toContain("todas as filiais");
    expect(t.gravacoes).toEqual([]);
    expect(await mudarRecurso(pedido("ponto_aprovar_leitor", "teste", { filial: ["loja-2", "loja-1"], motivo: "piloto" }))).toBeUndefined();
    expect(t.gravacoes[0].valores[0]).toMatchObject({ valor: { ligado: false, filiais: ["loja-2", "loja-1"] } });
    expect(t.gravacoes[1].valores[0]).toMatchObject({ valor_novo: { chave: "ponto_aprovar_leitor", situacao: "teste", filiais: ["F001", "F002"], motivo: "piloto" } });
  });

  it("regra financeira ou trabalhista só muda com quem aprovou e o motivo", async () => {
    const t = usar();
    expect((await mudarRecurso(pedido("dre_digitado_vale_sobre_trier", "ligado")))?.erro).toContain("Financeiro aprovou");
    expect((await mudarRecurso(pedido("ponto_espelho_congelado", "ligado", { aprovado_por: "Pessoa", motivo: "  " })))?.erro).toContain("RH aprovou");
    expect(t.gravacoes).toEqual([]);
    expect(await mudarRecurso(pedido("ponto_espelho_congelado", "ligado", { aprovado_por: "Pessoa", motivo: "decisão de dezembro" }))).toBeUndefined();
  });

  it("não passa por cima do que outra pessoa mudou depois que a tela abriu", async () => {
    const t = usar({ tabelas: { sistema_config: [{ chave: "recurso_ponto_aprovar_leitor", valor: { ligado: true } }], audit_logs: [], branches: [] } });
    expect((await mudarRecurso(pedido("ponto_aprovar_leitor", "ligado")))?.erro).toContain("Outra pessoa mudou");
    expect(t.gravacoes).toEqual([]);
  });

  it("o histórico junta o registro novo e o antigo, cada um no seu recurso", async () => {
    const linha = (id: string, quando: string, valor_novo: object) => ({ id, entidade: "sistema_config", created_at: quando, autor_nome: "Pessoa", valor_novo });
    usar({
      tabelas: {
        sistema_config: [{ chave: "recurso_ponto_aprovar_leitor", valor: { ligado: false, filiais: ["loja-1"] }, atualizado_em: "2026-12-23T12:00:00Z" }],
        audit_logs: [
          linha("1", "2026-12-20T12:00:00Z", { recurso: "Aprovar computador novo no leitor de digital", ligado: true }),
          linha("2", "2026-12-23T12:00:00Z", { recurso: "nome que mudou", chave: "ponto_aprovar_leitor", situacao: "teste", filiais: ["F001"], motivo: "piloto" }),
          linha("3", "2026-12-23T12:00:00Z", { outra_configuracao: 1 }),
        ],
      },
    });
    const r = await carregarRecursos();
    const leitor = r.find((x) => x.recurso === "ponto_aprovar_leitor")!;
    expect([leitor.situacao, leitor.filiais]).toEqual(["teste", ["loja-1"]]);
    expect(leitor.historico.map((h) => [h.situacao, h.filiais, h.motivo])).toEqual([["teste", ["F001"], "piloto"], ["ligado", [], null]]);
    expect(r.filter((x) => x.recurso !== "ponto_aprovar_leitor").every((x) => x.situacao === "desligado" && !x.historico.length)).toBe(true);
  });

  it("falha ao gravar aparece para a pessoa", async () => {
    usar({ falhar: (c) => (c.tabela === "sistema_config" ? "timeout" : undefined) });
    expect((await mudarRecurso(pedido("ponto_aprovar_leitor", "ligado")))?.erro).toContain("Não foi possível salvar");
  });

  it("sem resposta do banco, o recurso conta como desligado", async () => {
    usar({ falhar: (c) => (c.tabela === "rpc:recursos_ligados" ? "timeout" : undefined) });
    expect(await recursoLigado("ponto_aprovar_leitor")).toBe(false);
  });
});
