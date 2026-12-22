import { describe, expect, it } from "vitest";
import { emTransacao, type Banco } from "../apoio/banco";

const DIA = "2026-11-05";
const coleta = (db: Banco, relatorio: string, de = DIA, ate = de) => db.valor<string>("insert into public.vendas_coletas (relatorio, de, ate, status, erro) values ($1, $2, $3, 'ok', 'leitura: antes') returning id", [relatorio, de, ate]);
const trocar = (c: Banco, id: string, linhas: unknown) => c.numero("select public.vendas_trocar($1, $2::jsonb)", [id, JSON.stringify(linhas)]);

describe("troca das vendas numa transação só (0310)", () => {
  it("troca o dia inteiro e marca a busca como lida", () =>
    emTransacao(async (db) => {
      const [a, b] = [await db.filial(), await db.filial()];
      await db.linhas("insert into public.vendas_filial_dia (branch_id, data, venda) values ($1, $3, 10), ($2, $3, 20), ($1, '2026-11-04', 99)", [a, b, DIA]);
      const id = await coleta(db, "filiais");
      expect(await db.como("servico", (c) => trocar(c, id, [{ branch_id: a, atendimentos: 3, itens: 5, unidades: 5.5, valor_bruto: 120, desconto: 20, venda: 100 }]))).toBe(1);
      expect(await db.linhas("select data::text, venda::float, atendimentos, coleta_id from public.vendas_filial_dia order by data")).toEqual([
        { data: "2026-11-04", venda: 99, atendimentos: 0, coleta_id: null },
        { data: DIA, venda: 100, atendimentos: 3, coleta_id: id },
      ]);
      expect(await db.linhas("select lido_em is not null as lida, linhas, erro from public.vendas_coletas where id = $1", [id])).toEqual([{ lida: true, linhas: 1, erro: null }]);
    }));

  it.each([
    ["filiais", "vendas_filial_dia", { atendimentos: 1, itens: 1, unidades: 1, valor_bruto: 1, desconto: 0, venda: 50 }, {}],
    ["grupos", "vendas_grupo_dia", { grupo_codigo: 47, grupo_nome: "X", quantidade: 1, venda: 50, custo: 1 }, { grupo_codigo: 47, grupo_nome: "X" }],
    ["laboratorios", "vendas_laboratorio_dia", { laboratorio_codigo: 9, laboratorio_nome: "X", quantidade: 1, venda: 50, custo: 1 }, { laboratorio_codigo: 9, laboratorio_nome: "X" }],
    ["tele_filial", "vendas_tele_filial_dia", { venda: 50, atendimentos: 1 }, {}],
    ["atendimentos", "vendas_vendedor_dia", { vendedor_codigo: 7, vendedor_nome: "X", atendimentos: 1, venda: 50, custo: 1 }, { vendedor_codigo: 7, vendedor_nome: "X" }],
  ])("%s: uma linha ruim desfaz tudo e o número antigo continua", (relatorio, tabela, linha, chave) =>
    emTransacao(async (db) => {
      const a = await db.filial();
      const antiga = { branch_id: a, data: DIA, venda: 20, ...chave } as Record<string, unknown>;
      const colunas = Object.keys(antiga);
      await db.linhas(`insert into public.${tabela} (${colunas.join(", ")}) values (${colunas.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(antiga));
      const id = await coleta(db, relatorio);
      // a segunda linha aponta para uma filial que não existe
      const ruim = [{ branch_id: a, ...linha }, { branch_id: "00000000-0000-4000-8000-000000000001", ...linha }];
      await expect(db.como("servico", (c) => trocar(c, id, ruim))).rejects.toThrow(/foreign key/);
      expect(await db.linhas(`select venda::float from public.${tabela} where data = $1`, [DIA])).toEqual([{ venda: 20 }]);
      expect(await db.valor("select lido_em from public.vendas_coletas where id = $1", [id])).toBeNull();
      expect(await db.como("servico", (c) => trocar(c, id, [{ branch_id: a, ...linha }]))).toBe(1);
      expect(await db.linhas(`select venda::float from public.${tabela} where data = $1`, [DIA])).toEqual([{ venda: 50 }]);
    }));

  it("vendedor do dia: geral, tele-entrega e e-commerce não apagam a parte um do outro", () =>
    emTransacao(async (db) => {
      const a = await db.filial();
      const ler = () => db.linhas("select vendedor_codigo as cod, vendedor_nome as nome, venda::float, tele_venda::float as tele, ecom_venda::float as ecom from public.vendas_vendedor_dia where data = $1 order by 1", [DIA]);
      const por = async (relatorio: string, linhas: Record<string, unknown>[]) => {
        const id = await coleta(db, relatorio);
        await db.como("servico", (c) => trocar(c, id, linhas.map((l) => ({ branch_id: a, ...l }))));
      };
      await por("atendimentos", [{ vendedor_codigo: 1, vendedor_nome: "UM", atendimentos: 4, venda: 100, custo: 60 }, { vendedor_codigo: 2, vendedor_nome: "DOIS", atendimentos: 1, venda: 30, custo: 10 }]);
      await por("tele_entrega", [{ vendedor_codigo: 1, vendedor_nome: "UM", tele_atendimentos: 1, tele_venda: 40, tele_custo: 20 }]);
      await por("ecommerce", [{ vendedor_codigo: 1, ecom_venda: 15, ecom_atendimentos: 1 }, { vendedor_codigo: 3, ecom_venda: 8, ecom_atendimentos: 1 }]);
      expect(await ler()).toEqual([
        { cod: 1, nome: "UM", venda: 100, tele: 40, ecom: 15 },
        { cod: 2, nome: "DOIS", venda: 30, tele: 0, ecom: 0 },
        { cod: 3, nome: "VENDEDOR 3", venda: 0, tele: 0, ecom: 8 },
      ]);
      // o vendedor 2 saiu do relatório geral e não tem mais nada; o 3 continua por causa do e-commerce
      await por("atendimentos", [{ vendedor_codigo: 1, vendedor_nome: "UM", atendimentos: 5, venda: 110, custo: 66 }]);
      expect(await ler()).toEqual([
        { cod: 1, nome: "UM", venda: 110, tele: 40, ecom: 15 },
        { cod: 3, nome: "VENDEDOR 3", venda: 0, tele: 0, ecom: 8 },
      ]);
      await por("ecommerce", []);
      expect((await ler())[0]).toMatchObject({ cod: 1, venda: 110, ecom: 0 });
    }));

  it("vendedores por grupo troca o mês e guarda até que dia foi lido; período errado é recusado", () =>
    emTransacao(async (db) => {
      const a = await db.filial();
      const linha = { branch_id: a, vendedor_codigo: 1, vendedor_nome: "UM", grupo_codigo: 47, grupo_nome: "G", quantidade: 1, desconto: 0, custo: 1, venda: 10 };
      const id = await coleta(db, "vendedores", "2026-11-01", "2026-11-20");
      await db.como("servico", (c) => trocar(c, id, [linha]));
      expect(await db.linhas("select mes::text, lido_ate::text, venda::float from public.vendas_vendedor_grupo_mes")).toEqual([{ mes: "2026-11-01", lido_ate: "2026-11-20", venda: 10 }]);
      for (const [rel, de, ate] of [["vendedores", "2026-11-02", "2026-11-20"], ["vendedores", "2026-11-01", "2026-12-02"], ["filiais", "2026-11-01", "2026-11-02"], ["receita", "2026-11-01", "2026-11-01"]]) {
        const ruim = await coleta(db, rel, de, ate);
        await expect(db.como("servico", (c) => trocar(c, ruim, [])), `${rel} ${de} ${ate}`).rejects.toThrow(/dia 1|mais de um dia|não é trocado/);
      }
    }));

  it("só administrador e robô trocam", () =>
    emTransacao(async (db) => {
      const a = await db.filial();
      const linha = [{ branch_id: a, venda: 5, atendimentos: 1 }];
      const id = await coleta(db, "tele_filial");
      for (const papel of ["financeiro", "coordenador", "gerente", "ti"] as const) {
        const u = await db.usuario({ papel, branchId: a });
        await expect(db.como(u, (c) => trocar(c, id, linha)), papel).rejects.toThrow("não encontrada");
      }
      await expect(db.como(null, (c) => trocar(c, id, linha))).rejects.toThrow("permission denied");
      const admin = await db.usuario({ papel: "admin" });
      expect(await db.como(admin, (c) => trocar(c, id, linha))).toBe(1);
      await expect(db.como("servico", (c) => trocar(c, id, null))).rejects.toThrow("lista");
    }));

  it("venda por hora: só o robô, e uma hora ruim mantém as antigas", () =>
    emTransacao(async (db) => {
      const a = await db.filial();
      const trocarHoras = (c: Banco, linhas: unknown) => c.numero("select public.vendas_trocar_horas($1, $2, $3::jsonb)", [a, DIA, JSON.stringify(linhas)]);
      const horas = () => db.linhas("select hora, valor::float from public.vendas_hora_dia where branch_id = $1 order by hora", [a]);
      expect(await db.como("servico", (c) => trocarHoras(c, [{ hora: 7, vendas: 2, produtos: 3, valor: 30 }, { hora: 8, vendas: 1, produtos: 1, valor: 10 }]))).toBe(2);
      await expect(db.como("servico", (c) => trocarHoras(c, [{ hora: 7, vendas: 9, produtos: 9, valor: 90 }, { hora: 24, vendas: 1, produtos: 1, valor: 1 }]))).rejects.toThrow(/check constraint/);
      expect(await horas()).toEqual([{ hora: 7, valor: 30 }, { hora: 8, valor: 10 }]);
      expect(await db.como("servico", (c) => trocarHoras(c, []))).toBe(0);
      expect(await horas()).toEqual([]);
      const admin = await db.usuario({ papel: "admin" });
      await expect(db.como(admin, (c) => trocarHoras(c, []))).rejects.toThrow("permission denied");
    }));
});
