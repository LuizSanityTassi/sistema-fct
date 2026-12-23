import { describe, expect, it } from "vitest";
import { emTransacao, type Banco, type Papel, type Usuario } from "../apoio/banco";

// Como as regras eram até a 0378: as novas têm de mostrar exatamente as mesmas linhas.
const POR_FILIAL = "(select private.pode_ponto_filial(branch_id))";
const EU = "employee_id = (select private.meu_employee())";
const EQUIPE = "employee_id = any ((select private.equipe_do_gerente())::uuid[])";
const POR_FUNC = "(select private.pode_ver_ponto_func(employee_id))";
const ANTIGAS: Record<string, [string, string]> = {
  ponto_marcacoes: ["pmar_sel", `${EU} or ${POR_FILIAL} or ${EQUIPE}`],
  ponto_ajustes: ["paj_sel", `${EU} or solicitado_por = (select auth.uid()) or ${POR_FILIAL} or ${EQUIPE}`],
  ponto_justificativas: ["pjus_sel", `${EU} or solicitado_por = (select auth.uid()) or ${POR_FILIAL} or ${EQUIPE}`],
  ponto_fechamentos: ["pfec_sel", `${POR_FILIAL} or branch_id = (select private.filial_do_func(private.meu_employee()))`],
  ponto_programacao: ["pprg_sel", POR_FUNC],
  ponto_ausencias: ["paus_sel", POR_FUNC],
  esc_filiais: ["escfil_sel", "private.escala_acessa(branch_id)"],
  esc_colaboradores: ["esccol_sel", "private.escala_acessa(branch_id)"],
};
const PAPEIS: Papel[] = ["admin", "diretor_geral", "diretor_comercial", "coordenadora_financeira", "coordenadora_rh_dp", "consultoria", "coordenadora_marketing", "rh", "ti", "financeiro", "contador", "coordenador", "gerente", "lider_loja", "manutencao", "compras", "diretor_compras", "marketing", "usuario", "relogio"];

/** Todo perfil sem nada, com loja e funcionário e desativado; e os que têm filial extra, regional ou equipe em outra loja. */
async function cenario(db: Banco) {
  const lojas = [await db.filial({ regional: "Sul" }), await db.filial({ regional: "Sul" }), await db.filial({ regional: "Serra" }), await db.filial()];
  const funcs: string[] = [];
  for (const branchId of lojas) funcs.push(await db.funcionario({ branchId }), await db.funcionario({ branchId, status: "desligado" }));
  const novo = async (branchId: string) => (funcs.push(await db.funcionario({ branchId })), funcs.at(-1)!);
  const quem: [string, Usuario][] = [];
  for (const papel of PAPEIS) {
    quem.push([`${papel} sem nada`, await db.usuario({ papel })]);
    quem.push([`${papel} da loja 1`, await db.usuario({ papel, branchId: lojas[0], employeeId: await novo(lojas[0]), regional: "Sul" })]);
    quem.push([`${papel} desativado`, await db.usuario({ papel, branchId: lojas[0], employeeId: await novo(lojas[0]), regional: "Serra", ativo: false })]);
  }
  for (const papel of ["gerente", "lider_loja", "usuario", "coordenador"] as const) {
    quem.push([`${papel} com filiais extras`, await db.usuario({ papel, branchId: lojas[1], regional: "Serra", outrasFiliais: [lojas[2], lojas[3]] })]);
    const chefe = await novo(lojas[1]);
    quem.push([`${papel} com equipe em outra loja`, await db.usuario({ papel, branchId: lojas[1], employeeId: chefe })]);
    await db.linhas("update public.employees set gerente_employee_id = $1 where id = any ($2)", [chefe, [await novo(lojas[2]), await novo(lojas[3])]]);
  }
  // quem trabalha numa loja e bate ponto em outra
  await db.linhas("update public.employees set ponto_branch_id = $1 where id = $2", [lojas[2], await novo(lojas[0])]);
  quem.push(["usuário que virou admin", await db.usuario({ papel: "usuario", adminSistema: true })]);
  return { lojas, funcs, quem };
}

describe("ponto e escalas: as regras rápidas mostram o mesmo que as antigas", () => {
  it("as listas de filiais e de funcionários respondem igual às funções de uma em uma", () =>
    emTransacao(async (db) => {
      const { lojas, funcs, quem } = await cenario(db);
      const diferentes: string[] = [];
      for (const [nome, u] of quem) {
        await db.linhas("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u.id, role: "authenticated" })]);
        const erradas = await db.numero("select (select count(*) from public.branches b where b.id = any ($1) and private.pode_ver_filial(b.id) <> (b.id = any ((select private.filiais_visiveis())::uuid[]))) + (select count(*) from public.employees e where e.id = any ($2) and coalesce(private.pode_ver_ponto_func(e.id), false) <> (e.id = any ((select private.funcionarios_do_ponto())::uuid[])))", [lojas, funcs]);
        if (erradas) diferentes.push(`${nome}: ${erradas}`);
      }
      await db.linhas("select set_config('request.jwt.claims', '', true)");
      expect(diferentes).toEqual([]);
      expect(await db.valor("select private.filiais_visiveis()")).toEqual([]);
      await expect(db.como(null, (c) => c.linhas("select private.funcionarios_do_ponto()"))).rejects.toThrow("permission denied");
    }));

  it("a diretoria de compras continua vendo todas as filiais só para ler", () =>
    emTransacao(async (db) => {
      const u = await db.usuario({ papel: "diretor_compras" });
      const visiveis = "select cardinality(private.filiais_visiveis())";
      const total = await db.numero("select count(*) from public.branches");
      expect(await db.como(u, (c) => c.numero(visiveis))).toBe(0);
      // só leitura vale até o fim da transação, então é a última conta do teste
      await db.linhas("set transaction read only");
      await db.linhas("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u.id, role: "authenticated" })]);
      expect(await db.numero(visiveis)).toBe(total);
    }));

  it.each([
    ["marcações e ajustes", ["ponto_marcacoes", "ponto_ajustes"]],
    ["justificativas, fechamentos e escalas", ["ponto_justificativas", "ponto_fechamentos", "esc_filiais", "esc_colaboradores"]],
    ["folgas e ausências", ["ponto_programacao", "ponto_ausencias"]],
  ])("cada perfil lê as mesmas linhas: %s", (_, tabelas) =>
    emTransacao(async (db) => {
      const { lojas, funcs, quem } = await cenario(db);
      const pedinte = quem.find(([n]) => n === "marketing sem nada")![1].id;
      await db.linhas("insert into public.ponto_marcacoes (employee_id, branch_id, momento, tipo, metodo) select id, ponto_filial_id, '2026-11-10T11:00Z', 'entrada', 'relogio_pin' from public.employees where id = any ($1)", [funcs]);
      await db.linhas("insert into public.ponto_ajustes (employee_id, branch_id, data, acao, tipo_marcacao, horario_solicitado, motivo_tipo, motivo, solicitado_por) select id, ponto_filial_id, '2026-11-10', 'incluir', 'saida', '2026-11-10T20:00Z', 'outro', 'Teste', case when id = $2 then $3::uuid end from public.employees where id = any ($1)", [funcs, funcs[0], pedinte]);
      await db.linhas("insert into public.ponto_justificativas (employee_id, branch_id, inicio, fim, motivo_tipo, motivo, solicitado_por) select id, ponto_filial_id, '2026-11-10', '2026-11-10', 'outro', 'Teste', case when id = $2 then $3::uuid end from public.employees where id = any ($1)", [funcs, funcs[1], pedinte]);
      await db.linhas("insert into public.ponto_programacao (employee_id, data, folga, definido_por) select id, '2026-11-10', true, $2 from public.employees where id = any ($1)", [funcs, pedinte]);
      await db.linhas("insert into public.ponto_ausencias (employee_id, tipo, inicio, fim, registrado_por) select id, 'ferias', '2026-11-11', '2026-11-12', $2 from public.employees where id = any ($1)", [funcs, pedinte]);
      await db.linhas("insert into public.ponto_fechamentos (branch_id, competencia, status) select b, '2026-11-01', 'fechado' from unnest($1::uuid[]) b", [lojas]);
      await db.linhas("insert into public.esc_filiais (branch_id) select b from unnest($1::uuid[]) b on conflict do nothing", [lojas]);
      await db.linhas("insert into public.esc_colaboradores (branch_id, nome, funcao) select b, 'Pessoa de teste', 'atendente' from unnest($1::uuid[]) b", [lojas]);

      const ver = async () => {
        const r: Record<string, Record<string, string | null>> = {};
        for (const [nome, u] of quem) {
          r[nome] = await db.como(u, async (c) => {
            const [l] = await c.linhas<Record<string, string | null>>(`select ${tabelas.map((t) => `(select count(*) || ':' || md5(string_agg(x::text, ',' order by x::text)) from public.${t} x where ${/^ponto_(pro|aus)/.test(t) ? "employee_id = any ($2)" : "branch_id = any ($1)"}) as ${t}`).join(", ")} where $1::uuid[] is not null and $2::uuid[] is not null`, [lojas, funcs]);
            return l;
          });
        }
        return r;
      };
      const nova = await ver();
      for (const tabela of tabelas) await db.linhas(`alter policy ${ANTIGAS[tabela][0]} on public.${tabela} using (${ANTIGAS[tabela][1]})`);
      expect(nova).toEqual(await ver());

      // o teste só vale se os casos forem mesmo diferentes entre si
      const qtd = (nome: string, tabela = tabelas[0]) => Number(nova[nome][tabela]?.split(":")[0] ?? 0);
      expect(qtd("admin sem nada")).toBe(funcs.length);
      for (const n of ["gerente da loja 1", "coordenador da loja 1", "lider_loja com filiais extras", "gerente com equipe em outra loja"]) {
        expect(qtd(n), n).toBeGreaterThan(1);
        expect(qtd(n), n).toBeLessThan(qtd("admin sem nada"));
      }
      expect(qtd("usuario da loja 1")).toBe(1);
      if (tabelas.includes("ponto_ajustes")) expect(qtd("marketing sem nada", "ponto_ajustes")).toBe(1);
      for (const t of tabelas) for (const n of ["gerente desativado", "coordenador desativado", "usuario sem nada"]) expect(qtd(n, t), `${n} ${t}`).toBe(0);
      if (tabelas.includes("esc_colaboradores")) expect(qtd("gerente da loja 1", "esc_colaboradores")).toBe(1);
    }));
});
