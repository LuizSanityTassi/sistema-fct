// Aviso de banco, CNPJ e fornecedor novo (0350): fica até alguém conferir e liberar. A comparação é a de verdade (anomalias.ts) com
// a função de verdade do banco, rodada após rodada.
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { analisarBoletos, raizesDosBoletos } from "@/lib/conciliacao/anomalias";
import { historicoDosFornecedores } from "@/lib/conciliacao/historico";
import type { Database } from "@/lib/supabase/types";
import { type Banco, emTransacao, type Usuario } from "../apoio/banco";
import { semear } from "../apoio/fornecedores-antigos";

type Boleto = { n: number; banco?: string; cnpj?: string; valor?: number; filial?: number };
const CNPJ = "10000001000101";
const RAIZ = "10000001";
const costume = [1, 2, 3, 4, 5, 6].map((n) => ({ n, valor: 100 + n }));
const clienteDo = (db: Banco) =>
  ({
    rpc: async (nome: string, a: { p_raizes: string[]; p_gi: boolean }) => ({ data: await db.linhas(`select * from public.${nome}(p_raizes => $1, p_gi => $2)`, [a.p_raizes, a.p_gi]), error: null }),
  }) as unknown as SupabaseClient<Database>;

let relogio = 0;
/** Uma conciliação: compara com o histórico, grava os itens com os avisos e devolve os avisos de cada boleto. */
async function rodada(db: Banco, boletos: Boleto[], prefixo: "" | "gi_" = "") {
  const linhas = boletos.map(({ n, banco = "341", cnpj = CNPJ, valor = 100, filial = 301 }) => ({
    chave: `DDA${n}|${filial}`, grupo: "so_dda", categoria: "SO_DDA", beneficiario: "FORNECEDOR UM", cnpj, barra: banco + String(n).padStart(41, "0"), valor, vencimento: "2026-12-28", dados: {} as { anomalias?: string[] },
  }));
  analisarBoletos(linhas, await historicoDosFornecedores(clienteDo(db), raizesDosBoletos(linhas), prefixo === "gi_"), [], []);
  const id = await db.valor<string>(`insert into public.${prefixo}conc_conciliacoes (criado_em, fil_min, fil_max) values (timestamptz '2026-12-22 09:00-03' + make_interval(mins => $1), 301, 504) returning id`, [++relogio]);
  for (const l of linhas)
    await db.linhas(`insert into public.${prefixo}conc_itens (conciliacao_id, chave, grupo, categoria, beneficiario, cnpj, barra, valor, vencimento, dados) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [
      id, l.chave, l.grupo, l.categoria, l.beneficiario, l.cnpj, l.barra, l.valor, l.vencimento, JSON.stringify(l.dados),
    ]);
  return (n: number) => (linhas.find((l) => l.chave.startsWith(`DDA${n}|`))?.dados.anomalias ?? []).join(" · ");
}
const liberar = (db: Banco, quem: Usuario, tipo: string, valor: string) =>
  db.como(quem, (d) => d.valor<string>("insert into public.conc_avisos_liberados (raiz, tipo, valor, liberado_por) values ($1, $2, $3, $4) returning id", [RAIZ, tipo, valor, quem.id]));
const desfazer = (db: Banco, quem: Usuario, id: string) => db.como(quem, (d) => d.atingiu("update public.conc_avisos_liberados set desfeito_em = now(), desfeito_por = $2 where id = $1", [id, quem.id]));

describe("aviso de banco, CNPJ e fornecedor novo", () => {
  it("banco diferente avisa em todas as rodadas, some quando liberam e volta quando desfazem", () =>
    emTransacao(async (db) => {
      const financeiro = await db.usuario({ papel: "financeiro" });
      await rodada(db, costume);
      const suspeito = { n: 50, banco: "237" };
      for (let i = 1; i <= 3; i++) expect((await rodada(db, [...costume, suspeito]))(50), `${i}ª rodada`).toContain("banco diferente do habitual (antes: 341; agora: 237)");

      // outro boleto do mesmo banco não vale como prova de que o banco é conhecido
      const dois = await rodada(db, [...costume, suspeito, { n: 51, banco: "237" }]);
      expect(dois(50)).toContain("banco diferente");
      expect(dois(51)).toContain("banco diferente");
      // nem o mesmo boleto quando a filial dele muda
      expect((await rodada(db, [...costume, { ...suspeito, filial: 302 }]))(50)).toContain("banco diferente");

      const id = await liberar(db, financeiro, "banco", "237");
      const liberado = await rodada(db, [...costume, suspeito, { n: 51, banco: "237" }, { n: 52, banco: "001" }]);
      expect([liberado(50), liberado(51), liberado(1)]).toEqual(["", "", ""]);
      expect(liberado(52), "liberar um banco não libera outro").toContain("agora: 001");

      expect(await desfazer(db, financeiro, id)).toBe(1);
      const desfeito = await rodada(db, [...costume, suspeito, { n: 51, banco: "237" }]);
      expect(desfeito(50)).toContain("banco diferente");
      expect(desfeito(51)).toContain("banco diferente");
      await liberar(db, financeiro, "banco", "237");
      expect((await rodada(db, [...costume, suspeito]))(50), "dá para liberar de novo").toBe("");
    }));

  it("fornecedor antigo continua sem aviso, com um banco ou com dois", () =>
    emTransacao(async (db) => {
      await rodada(db, [...costume, { n: 7, banco: "001" }, { n: 8, banco: "001" }]);
      const r = await rodada(db, [...costume, { n: 7, banco: "001" }, { n: 8, banco: "001" }, { n: 9 }, { n: 10, banco: "001" }]);
      expect([1, 7, 8, 9, 10].map(r)).toEqual(["", "", "", "", ""]);
    }));

  it("CNPJ novo e fornecedor novo também continuam até liberarem", () =>
    emTransacao(async (db) => {
      const financeiro = await db.usuario({ papel: "financeiro" });
      await rodada(db, costume);
      const outraFilial = { n: 60, cnpj: `${RAIZ}000999` };
      const novo = { n: 70, cnpj: "20000002000101" };
      for (let i = 1; i <= 3; i++) {
        const r = await rodada(db, [...costume, outraFilial, novo]);
        expect(r(60), `${i}ª rodada`).toContain("CNPJ do beneficiário novo");
        expect(r(70), `${i}ª rodada`).toContain("Fornecedor novo");
      }
      await liberar(db, financeiro, "cnpj", outraFilial.cnpj);
      await db.como(financeiro, (d) => d.linhas("insert into public.conc_avisos_liberados (raiz, tipo, valor, liberado_por) values ('20000002', 'fornecedor', '20000002', $1)", [financeiro.id]));
      const r = await rodada(db, [...costume, outraFilial, novo, { n: 71, cnpj: "20000002000101", valor: 80 }]);
      expect([r(60), r(70), r(71)]).toEqual(["", "", ""]);
    }));

  it("fornecedor nunca liberado, já com vários boletos, continua travando a troca de banco", () =>
    emTransacao(async (db) => {
      const conhecido = { n: 90, cnpj: "30000003000101" };
      await rodada(db, [conhecido]);
      expect((await rodada(db, [conhecido, ...costume]))(1)).toContain("Fornecedor novo");
      const r = await rodada(db, [...costume, { n: 50, banco: "237" }]);
      expect(r(1)).toContain("Fornecedor novo");
      expect(r(50)).toContain("banco diferente do habitual");
    }));

  it("a conciliação GI usa a mesma regra, com os boletos dela", () =>
    emTransacao(async (db) => {
      await rodada(db, [...costume, { n: 50, banco: "237" }, { n: 51, banco: "237" }]);
      await rodada(db, costume, "gi_");
      for (let i = 1; i <= 2; i++) expect((await rodada(db, [...costume, { n: 50, banco: "237" }], "gi_"))(50), `${i}ª rodada`).toContain("banco diferente do habitual");
    }));

  it("sem avisos, o que é conhecido e os valores são os mesmos da função antiga", () =>
    emTransacao(async (db) => {
      await db.linhas(semear(900, 6, 60));
      const raizes = (await db.linhas<{ raiz: string }>("select distinct raiz from public.conc_boletos_atuais")).map((r) => r.raiz);
      expect(raizes.length).toBeGreaterThan(50);
      const [antes, agora] = [
        await db.linhas(`select raiz, valores, (select jsonb_agg(x order by x) from unnest(bancos) x) as bancos, (select jsonb_agg(x order by x) from unnest(cnpjs) x) as cnpjs from public.conc_fornecedor_historico($1) order by raiz`, [raizes]),
        await db.linhas(`select raiz, valores, (select jsonb_agg(x ->> 1 order by x ->> 1) from jsonb_array_elements(habitos) x where x ->> 0 = 'banco') as bancos,
          (select jsonb_agg(x ->> 1 order by x ->> 1) from jsonb_array_elements(habitos) x where x ->> 0 = 'cnpj') as cnpjs from public.conc_fornecedor_habitos($1) order by raiz`, [raizes]),
      ];
      expect(agora).toEqual(antes);
    }));
});

describe("quem libera", () => {
  it("financeiro e administrador liberam, contador só vê, os outros nem veem", () =>
    emTransacao(async (db) => {
      const ver = (d: Banco) => d.numero("select count(*) from public.conc_avisos_liberados");
      for (const papel of ["admin", "diretor_geral", "coordenadora_financeira", "financeiro"] as const) {
        const quem = await db.usuario({ papel });
        const id = await liberar(db, quem, "banco", "237");
        expect(await db.como(quem, ver), papel).toBeGreaterThan(0);
        expect(await desfazer(db, quem, id), papel).toBe(1);
      }
      const total = await ver(db);
      const contador = await db.usuario({ papel: "contador" });
      expect(await db.como(contador, ver)).toBe(total);
      await expect(liberar(db, contador, "banco", "237")).rejects.toThrow(/row-level security/);
      for (const papel of ["gerente", "coordenador", "rh", "compras", "usuario"] as const) {
        const quem = await db.usuario({ papel });
        expect(await db.como(quem, ver), papel).toBe(0);
        await expect(liberar(db, quem, "banco", "237"), papel).rejects.toThrow(/row-level security/);
      }
      await expect(db.como(null, ver)).rejects.toThrow(/permission denied/);
      await expect(db.como(null, (d) => d.linhas("select * from public.conc_fornecedor_habitos('{10000001}')"))).rejects.toThrow(/permission denied/);
    }));

  it("ninguém libera em nome de outro, muda o que foi liberado nem apaga; liberar duas vezes o mesmo é recusado", () =>
    emTransacao(async (db) => {
      const [ana, bia] = [await db.usuario({ papel: "financeiro" }), await db.usuario({ papel: "financeiro" })];
      await expect(db.como(ana, (d) => d.linhas("insert into public.conc_avisos_liberados (raiz, tipo, valor, liberado_por) values ($1, 'banco', '237', $2)", [RAIZ, bia.id]))).rejects.toThrow(/row-level security/);
      const id = await liberar(db, ana, "banco", "237");
      await expect(liberar(db, bia, "banco", "237")).rejects.toThrow(/conc_avisos_liberados_ativo/);
      await expect(db.como(bia, (d) => d.linhas("update public.conc_avisos_liberados set valor = '001' where id = $1", [id]))).rejects.toThrow(/permission denied/);
      await expect(db.como(bia, (d) => d.linhas("delete from public.conc_avisos_liberados where id = $1", [id]))).rejects.toThrow(/permission denied/);
      await expect(db.como(bia, (d) => d.linhas("update public.conc_avisos_liberados set desfeito_em = now(), desfeito_por = $2 where id = $1", [id, ana.id]))).rejects.toThrow(/row-level security/);
      expect(await desfazer(db, bia, id)).toBe(1);
      expect(await desfazer(db, bia, id), "já desfeito não muda mais").toBe(0);
    }));
});
