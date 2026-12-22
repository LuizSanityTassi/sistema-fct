import { describe, expect, it } from "vitest";
import { COLUNAS_PESSOAIS } from "@/lib/rh/dados-pessoais";
import { emTransacao, type Banco, type Usuario } from "../apoio/banco";

const CPF = "529.982.247-25";
const PESSOAIS = { cpf: CPF, rg: "1234567", pis: "11122233344", raca_cor: "Parda", endereco: "Rua de Teste", observacoes: "Prefere o turno da manhã" };

/** Uma pessoa com cadastro completo na loja, e quem pode querer lê-lo. */
async function cenario(db: Banco) {
  const empresa = await db.empresa();
  const [loja, outra] = [await db.filial({ empresa, regional: "Sul" }), await db.filial({ empresa, regional: "Norte" })];
  const pessoa = await db.funcionario({ branchId: loja, nome: "Fulana de Teste Cadastral" });
  await db.linhas("update public.employees set cpf = $2, rg = $3, pis = $4, raca_cor = $5, endereco = $6, observacoes = $7 where id = $1", [pessoa, ...Object.values(PESSOAIS)]);
  return { loja, outra, pessoa };
}
const daFicha = (db: Banco, quem: Usuario, pessoa: string) => db.como(quem, (c) => c.valor<Record<string, unknown> | null>("select public.rh_dados_pessoais($1)", [pessoa]));

describe("dados pessoais do funcionário", () => {
  it("gerente, coordenador e diretor de compras veem a pessoa, mas não leem CPF, RG, raça/cor nem observações na tabela", () =>
    emTransacao(async (db) => {
      const { loja, pessoa } = await cenario(db);
      const quem = [await db.usuario({ papel: "gerente", branchId: loja }), await db.usuario({ papel: "coordenador", regional: "Sul" }), await db.usuario({ papel: "diretor_compras" }), await db.usuario({ papel: "rh" })];
      for (const u of quem) {
        expect(await db.como(u, (c) => c.valor("select nome from public.employees where id = $1", [pessoa])), u.papel).toBe("Fulana de Teste Cadastral");
        for (const coluna of ["cpf", "rg", "raca_cor", "observacoes", "*"])
          await expect(db.como(u, (c) => c.linhas(`select ${coluna} from public.employees where id = $1`, [pessoa])), `${u.papel} ${coluna}`).rejects.toThrow("permission denied");
      }
      expect(await db.como(null, (c) => c.linhas("select nome from public.employees"))).toEqual([]);
      await expect(db.como(null, (c) => c.linhas("select cpf from public.employees"))).rejects.toThrow("permission denied");
    }));

  it("são exatamente estas as colunas fechadas: coluna nova precisa de uma decisão", () =>
    emTransacao(async (db) => {
      const fechadas = await db.linhas<{ c: string }>("select column_name c from information_schema.columns where table_schema = 'public' and table_name = 'employees' and not has_column_privilege('authenticated', 'public.employees', column_name, 'select')");
      expect(fechadas.map((l) => l.c).sort()).toEqual([...COLUNAS_PESSOAIS].sort());
    }));

  it("administrador e RH recebem tudo pela função; os outros, o CPF mascarado e as observações; quem não vê a pessoa, nada", () =>
    emTransacao(async (db) => {
      const { loja, outra, pessoa } = await cenario(db);
      for (const papel of ["admin", "coordenadora_rh_dp", "rh"] as const) expect(await daFicha(db, await db.usuario({ papel }), pessoa), papel).toMatchObject({ ...PESSOAIS, cpf_mascarado: "***.***.**7-25" });
      const parte = { cpf_mascarado: "***.***.**7-25", observacoes: PESSOAIS.observacoes };
      for (const d of [{ papel: "gerente", branchId: loja }, { papel: "lider_loja", branchId: loja }, { papel: "coordenador", regional: "Sul" }, { papel: "diretor_compras" }] as const)
        expect(await daFicha(db, await db.usuario(d), pessoa), d.papel).toEqual(parte);
      for (const d of [{ papel: "gerente", branchId: outra }, { papel: "coordenador", regional: "Norte" }, { papel: "financeiro" }, { papel: "usuario", branchId: loja }, { papel: "rh", ativo: false }] as const)
        expect(await daFicha(db, await db.usuario(d), pessoa), d.papel).toBeFalsy();
      await expect(db.como(null, (c) => c.valor("select public.rh_dados_pessoais($1)", [pessoa]))).rejects.toThrow("permission denied");
    }));

  it("CPF que falta ou está incompleto não vira CPF mascarado inventado", () =>
    emTransacao(async (db) => {
      const { pessoa } = await cenario(db);
      const rh = await db.usuario({ papel: "rh" });
      const mascara = async (cpf: string | null) => (await db.linhas("update public.employees set cpf = $2 where id = $1", [pessoa, cpf]), (await daFicha(db, rh, pessoa))?.cpf_mascarado);
      expect([await mascara(null), await mascara(""), await mascara("123"), await mascara("52998224725")]).toEqual([null, null, "***", "***.***.**7-25"]);
    }));

  it("o RH continua cadastrando e corrigindo; o gerente continua sem gravar", () =>
    emTransacao(async (db) => {
      const { loja, pessoa } = await cenario(db);
      const [rh, gerente] = [await db.usuario({ papel: "rh" }), await db.usuario({ papel: "gerente", branchId: loja })];
      const nova = await db.como(rh, (c) => c.valor<string>("insert into public.employees (branch_id, nome, cpf) values ($1, 'Pessoa Nova de Teste', $2) returning id", [loja, CPF]));
      expect(nova).toBeTruthy();
      expect(await db.como(rh, (c) => c.atingiu("update public.employees set cpf = null, rg = '9' where id = $1", [pessoa]))).toBe(1);
      expect(await db.como(gerente, (c) => c.atingiu("update public.employees set rg = '8' where id = $1", [pessoa]))).toBe(0);
      expect((await daFicha(db, rh, pessoa))?.rg).toBe("9");
    }));

  it("a busca do portal continua funcionando para todos, e por CPF só para administrador e RH", () =>
    emTransacao(async (db) => {
      const { loja, pessoa } = await cenario(db);
      const achou = async (papel: Usuario["papel"], q: string) => {
        const u = await db.usuario({ papel, branchId: loja });
        return (await db.como(u, (c) => c.linhas<{ id: string }>("select id from public.busca_global($1) where tipo = 'funcionario'", [q]))).some((l) => l.id === pessoa);
      };
      expect([await achou("rh", CPF), await achou("admin", "52998224725"), await achou("gerente", CPF), await achou("rh", "5299822472")]).toEqual([true, true, false, false]);
      expect([await achou("rh", "fulana cadastral"), await achou("gerente", "fulana cadastral"), await achou("usuario", "fulana cadastral")]).toEqual([true, true, false]);
    }));

  it("na folha para assinatura, CPF e PIS saem para o RH e para o gerente da equipe, não para o coordenador", () =>
    emTransacao(async (db) => {
      const { loja, outra, pessoa } = await cenario(db);
      const doUsuario = async (d: Parameters<Banco["usuario"]>[0]) => {
        const u = await db.usuario(d);
        return db.como(u, (c) => c.linhas("select * from public.ponto_folha_documentos($1)", [[pessoa]]));
      };
      const documentos = [{ employee_id: pessoa, cpf: CPF, pis: PESSOAIS.pis }];
      for (const d of [{ papel: "admin" }, { papel: "rh" }, { papel: "gerente", branchId: loja }, { papel: "lider_loja", branchId: loja }] as const) expect(await doUsuario(d), d.papel).toEqual(documentos);
      for (const d of [{ papel: "gerente", branchId: outra }, { papel: "coordenador", regional: "Sul" }, { papel: "diretor_compras" }, { papel: "financeiro" }] as const) expect(await doUsuario(d), d.papel).toEqual([]);
    }));

  it("o teste de permissões do banco continua medindo o que cada papel grava", () =>
    emTransacao(async (db) => {
      await cenario(db);
      const rh = await db.usuario({ papel: "rh" });
      const r = await db.valor<Record<string, { funcionarios: number; upd_funcionarios_linhas: number }>>("select private.teste_permissoes(array[$1]::uuid[])", [rh.id]);
      expect(r[rh.id].upd_funcionarios_linhas).toBe(r[rh.id].funcionarios);
      expect(r[rh.id].funcionarios).toBeGreaterThan(0);
    }));
});
