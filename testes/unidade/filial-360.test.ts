import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LinhaChamado } from "@/lib/chamados/situacoes";
import type { Sessao } from "@/lib/auth/session";
import { itensDeAtencao, type DadosAtencao } from "@/lib/filiais/atencao";
import { hojeBrasil, somarDias } from "@/lib/validacao/datas";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
const { acompanhaFilial, carregarFicha360Filial } = await import("@/lib/data/ficha-filial");
const { chamadosPassadosDaFicha, gastosDaFicha } = await import("@/lib/data/ficha-filial-abas");

const LOJA = "00000000-0000-4000-8000-0000000000a1";
const OUTRA = "00000000-0000-4000-8000-0000000000a2";
const HOJE = hojeBrasil();
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

const chamado = (extra: Partial<LinhaChamado> = {}): LinhaChamado => ({
  status: "em_atendimento",
  responsavel: "x",
  prioridade: "normal",
  created_at: new Date().toISOString(),
  prazo_desde: new Date().toISOString(),
  resolved_at: null,
  primeira_resposta_em: null,
  ...extra,
});
const base: DadosAtencao = {
  filialId: LOJA,
  hoje: HOJE,
  filialTrier: 7,
  documentos: { vencidos: 0, semDocumento: 0, vencendo: 0 },
  aso: { vencido: 0, sem_aso: 0 },
  quebrasAbertas: 0,
  ddaAVencer: 0,
  chamados: [],
  garantias: [],
  ajustesPonto: 0,
  checklistsAguardando: 0,
};
const chaves = (d: Partial<DadosAtencao>) => itensDeAtencao({ ...base, ...d }).map((i) => i.chave);

describe("o que precisa de atenção na filial", () => {
  it("nada pendente: lista vazia", () => expect(chaves({})).toEqual([]));

  it("consulta que falhou não vira item", () => {
    expect(chaves({ documentos: null, aso: null, quebrasAbertas: null, ddaAVencer: null, chamados: null, garantias: null, ajustesPonto: null, checklistsAguardando: null })).toEqual([]);
  });

  it("vem do mais grave para o menos grave", () => {
    const itens = itensDeAtencao({ ...base, quebrasAbertas: 1, aso: { vencido: 2, sem_aso: 1 }, documentos: { vencidos: 1, semDocumento: 0, vencendo: 3 }, ddaAVencer: 4 });
    expect(itens.map((i) => i.tom)).toEqual(["perigo", "perigo", "alerta", "alerta", "atencao", "atencao"]);
    expect(itens[0].texto).toBe("1 alvará ou licença vencido");
    expect(itens[1].texto).toBe("2 funcionários com ASO vencido");
  });

  it("chamado crítico e primeira resposta atrasada abrem a lista desta filial", () => {
    const velho = "2026-01-02T12:00:00Z";
    const itens = itensDeAtencao({ ...base, chamados: [chamado({ prioridade: "critica" }), chamado({ prazo_desde: velho, created_at: velho }), chamado()] });
    expect(itens.map((i) => [i.chave, i.texto])).toEqual([
      ["chamado_critico", "1 chamado crítico aberto"],
      ["chamado_prazo", "1 chamado sem a primeira resposta no prazo"],
    ]);
    for (const i of itens) expect(new URL(i.href, "http://x").searchParams.get("filial")).toBe(LOJA);
  });

  it("DDA a vencer leva a mesma janela da contagem; sem número do Trier, abre a aba", () => {
    const [i] = itensDeAtencao({ ...base, ddaAVencer: 2 });
    const q = new URL(i.href, "http://x").searchParams;
    expect([q.get("filial"), q.get("venc_de"), q.get("venc_ate")]).toEqual(["7", HOJE, somarDias(HOJE, 3)]);
    expect(itensDeAtencao({ ...base, ddaAVencer: 2, filialTrier: null })[0].href).toBe(`/filiais/${LOJA}?aba=financeiro`);
  });

  it("garantia: só a que ainda vale e está acabando", () => {
    expect(chaves({ garantias: [null, somarDias(HOJE, -1), somarDias(HOJE, 900)] })).toEqual([]);
    expect(chaves({ garantias: [HOJE] })).toEqual(["garantia"]);
  });
});

/** Banco em memória que anota as tabelas lidas. */
function usar(o: Opcoes = {}) {
  const lidas = new Set<string>();
  t.banco = supabaseFalso({
    ...o,
    falhar: (c) => {
      lidas.add(c.tabela);
      return o.falhar?.(c);
    },
  });
  return lidas;
}
const sessao = (papel: Sessao["papel"], bloqueios: string[] = []) => ({ papel, bloqueios, telasExtras: [] });

describe("cada aba lê só o que mostra", () => {
  it("a aba Pessoas não lê financeiro, caixa nem chamados", async () => {
    const lidas = usar();
    const d = await carregarFicha360Filial(LOJA, sessao("admin"), "pessoas");
    expect([...lidas].sort()).toEqual(["employee_aso", "employees"]);
    expect(d.pessoas).not.toBeNull();
    expect(d.falhas).toEqual([]);
  });

  it("aba que lê o que é dela não consulta nada aqui, mas sabe o que a pessoa pode ver", async () => {
    const lidas = usar();
    const d = await carregarFicha360Filial(LOJA, sessao("financeiro"), null);
    expect(lidas.size).toBe(0);
    expect([d.ve.vendas, d.ve.ponto, d.ve.pessoas, d.ve.folha]).toEqual([true, false, false, false]);
  });

  it.each([
    ["ti", { vendas: false, ponto: false, auditorias: false, coordenacao: false, financeiro: false, pessoas: false, chamados: true }],
    ["rh", { vendas: false, ponto: true, decidePonto: true, financeiro: false, folha: true }],
    ["coordenador", { vendas: true, ponto: true, decidePonto: false, auditorias: true, coordenacao: true, financeiro: false }],
    ["gerente", { vendas: true, ponto: true, decidePonto: true, auditorias: true, financeiro: false, folha: false }],
  ] as const)("o que o papel %s vê segue o menu", async (papel, esperado) => {
    usar();
    const d = await carregarFicha360Filial(LOJA, sessao(papel), null);
    expect(d.ve).toMatchObject(esperado);
  });

  it("chamados com falha voltam nulos e entram no aviso", async () => {
    usar({ falhar: (c) => (c.tabela === "tickets" ? "statement timeout" : undefined), rpc: { equipamentos_resumo: () => [] } });
    const d = await carregarFicha360Filial(LOJA, sessao("ti"), "ti");
    expect(d.chamados).toBeNull();
    expect(d.falhas).toContain("chamados");
  });
});

describe("quem acompanha a filial", () => {
  const filial = { id: LOJA, regional: "Sul" };
  const eu = (papel: Sessao["papel"], extra: object = {}) => ({ id: "eu", papel, branchId: null, regional: null, ...extra });
  const acesso = (user_id: string, branch_id: string) => ({ tabelas: { user_branch_access: [{ user_id, branch_id }] } });

  it.each(["admin", "rh", "ti", "financeiro"] as const)("%s acompanha todas, sem consulta", async (papel) => {
    const lidas = usar();
    expect(await acompanhaFilial(eu(papel), filial)).toBe(true);
    expect(lidas.size).toBe(0);
  });
  it("gerente: a loja dele e as extras; a de outro, não", async () => {
    usar(acesso("eu", LOJA));
    expect(await acompanhaFilial(eu("gerente", { branchId: OUTRA }), filial)).toBe(true);
    usar(acesso("outra pessoa", LOJA));
    expect(await acompanhaFilial(eu("gerente", { branchId: LOJA }), filial)).toBe(true);
    expect(await acompanhaFilial(eu("gerente", { branchId: OUTRA }), filial)).toBe(false);
  });
  it("coordenador: só a regional dele", async () => {
    usar();
    expect(await acompanhaFilial(eu("coordenador", { regional: "Sul" }), filial)).toBe(true);
    expect(await acompanhaFilial(eu("coordenador", { regional: "Serra" }), filial)).toBe(false);
    expect(await acompanhaFilial(eu("coordenador"), { id: LOJA, regional: null })).toBe(false);
  });
  it("falha na consulta não vira 'não acompanha'", async () => {
    usar({ falhar: () => "statement timeout" });
    await expect(acompanhaFilial(eu("gerente", { branchId: OUTRA }), filial)).rejects.toThrow();
  });
});

describe("manutenção e histórico da filial", () => {
  const gasto = (id: string, valor: number, extra: object = {}, ticket: object = {}) => ({
    id,
    valor,
    descricao: id,
    data_gasto: HOJE,
    aprovado_em: "2026-01-01T00:00:00Z",
    ticket: { id: `t-${id}`, numero: 1, titulo: "x", status: "resolvido", branch_id: LOJA, ...ticket },
    ...extra,
  });

  it("soma só o aprovado de chamado não cancelado, e mostra à parte o que espera aprovação", async () => {
    usar({
      tabelas: {
        ticket_gastos: [
          gasto("a", 10.1),
          gasto("b", 20.2),
          gasto("c", 5, { aprovado_em: null }),
          gasto("d", 99, {}, { status: "cancelado" }),
          gasto("e", 77, {}, { branch_id: OUTRA }),
          gasto("f", 66, { data_gasto: "2020-01-01" }),
        ],
      },
    });
    const g = await gastosDaFicha(LOJA);
    expect([g.aprovados.total, g.aprovados.quantidade]).toEqual([30.3, 2]);
    expect([g.pendentes.total, g.pendentes.quantidade]).toEqual([5, 1]);
  });

  it("passa de 1.000 gastos sem cortar a soma", async () => {
    usar({ tabelas: { ticket_gastos: Array.from({ length: 1001 }, (_, i) => gasto(String(i).padStart(5, "0"), 1)) } });
    expect((await gastosDaFicha(LOJA)).aprovados.total).toBe(1001);
  });

  it("conta os assuntos que se repetem, sem os cancelados e sem os de outra loja", async () => {
    const c = (id: string, extra: object = {}) => ({ id, numero: 1, titulo: id, categoria: "ti", subcategoria: null, status: "resolvido", created_at: new Date().toISOString(), resolved_at: null, branch_id: LOJA, ...extra });
    usar({ tabelas: { tickets: [c("1"), c("2"), c("3", { status: "aberto" }), c("4", { status: "cancelado" }), c("5", { branch_id: OUTRA }), c("6", { categoria: "manutencao" })] } });
    const h = await chamadosPassadosDaFicha(LOJA);
    expect(h.total).toBe(4);
    expect(h.assuntos.map(([, n]) => n)).toEqual([3, 1]);
    expect(h.encerrados.map((x) => x.id).sort()).toEqual(["1", "2", "4", "6"]);
  });

  it("falha na leitura vira erro, nunca zero", async () => {
    usar({ falhar: () => "statement timeout" });
    await expect(gastosDaFicha(LOJA)).rejects.toThrow();
    await expect(chamadosPassadosDaFicha(LOJA)).rejects.toThrow();
  });
});
