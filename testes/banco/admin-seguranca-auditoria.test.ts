// A trilha de auditoria: quem escreve nela, o que o banco registra sozinho e o nome de quem fez depois que o usuário é excluído.
import { expect, it } from "vitest";
import { type Banco, emTransacao, type Usuario } from "../apoio/banco";

type Registro = { acao: string; entidade: string; registro_id: string | null; user_id: string | null; autor_nome: string | null; valor_anterior: Record<string, unknown> | null; valor_novo: Record<string, unknown> | null };
const doBanco = (db: Banco, entidade: string, registro: string) =>
  db.linhas<Registro>("select acao, entidade, registro_id, user_id, autor_nome, valor_anterior, valor_novo from public.audit_logs where origem = 'banco' and entidade = $1 and registro_id = $2 order by acao", [entidade, registro]);
const limpar = (db: Banco) => db.linhas("delete from public.audit_logs");
const excluir = (db: Banco, quem: Usuario) => db.linhas("delete from auth.users where id = $1", [quem.id]);

it("o banco registra sozinho quem mudou papel, unidade, tela e comitê de alguém, com antes e depois", () =>
  emTransacao(async (db) => {
    const filial = await db.filial();
    const [admin, pessoa] = [await db.usuario({ papel: "admin" }), await db.usuario({ papel: "gerente", branchId: filial })];
    await limpar(db);
    await db.como(admin, async (d) => {
      await d.linhas("update public.profiles set papel = 'financeiro', ultimo_acesso = now() where id = $1", [pessoa.id]);
      await d.linhas("insert into public.user_branch_access (user_id, branch_id) values ($1, $2)", [pessoa.id, filial]);
      await d.linhas("insert into public.acesso_telas (user_id, rota, pode_editar) values ($1, '/financeiro/fluxo-caixa', false)", [pessoa.id]);
      await d.linhas("update public.acesso_telas set pode_editar = true where user_id = $1", [pessoa.id]);
      await d.linhas("insert into public.denuncia_responsaveis (user_id, liberado_por) values ($1, $2)", [pessoa.id, admin.id]);
      await d.linhas("delete from public.denuncia_responsaveis where user_id = $1", [pessoa.id]);
    });
    expect(await doBanco(db, "profiles", pessoa.id)).toEqual([
      { acao: "editar", entidade: "profiles", registro_id: pessoa.id, user_id: admin.id, autor_nome: "Teste admin", valor_anterior: { papel: "gerente" }, valor_novo: { papel: "financeiro" } },
    ]);
    expect(await doBanco(db, "user_branch_access", pessoa.id)).toMatchObject([{ acao: "criar", valor_novo: { branch_id: filial } }]);
    expect(await doBanco(db, "acesso_telas", pessoa.id)).toMatchObject([
      { acao: "criar", valor_novo: { rota: "/financeiro/fluxo-caixa", pode_editar: false } },
      { acao: "editar", valor_anterior: { pode_editar: false }, valor_novo: { rota: "/financeiro/fluxo-caixa", pode_editar: true } },
    ]);
    expect((await doBanco(db, "denuncia_responsaveis", pessoa.id)).map((r) => r.acao)).toEqual(["criar", "excluir"]);
  }));

it("salário e folha mudados direto no banco dizem de quem é, o valor antes e o depois", () =>
  emTransacao(async (db) => {
    const filial = await db.filial();
    const admin = await db.usuario({ papel: "admin" });
    const ficha = await db.funcionario({ branchId: filial });
    const salario = await db.valor<string>("insert into public.employee_salaries (employee_id, salario, vigencia_inicio) values ($1, 1000, '2026-01-01') returning id", [ficha]);
    const folha = await db.valor<string>("insert into public.payroll_records (employee_id, competencia, salario_base, horas_extras, adicionais, beneficios, descontos, valor_liquido) values ($1, '2026-01', 1000, 0, 0, 0, 0, 1000) returning id", [ficha]);
    await limpar(db);
    await db.como(admin, async (d) => {
      await d.linhas("update public.employee_salaries set salario = 1500 where id = $1", [salario]);
      await d.linhas("update public.payroll_records set descontos = 100 where id = $1", [folha]);
      await d.linhas("update public.payroll_records set descontos = 100 where id = $1", [folha]); // salvar sem mudar nada não vira registro
      await d.linhas("delete from public.payroll_records where id = $1", [folha]);
    });
    expect(await doBanco(db, "employee_salaries", salario)).toMatchObject([{ acao: "editar", user_id: admin.id, valor_anterior: { salario: 1000 }, valor_novo: { employee_id: ficha, salario: 1500 } }]);
    const daFolha = await doBanco(db, "payroll_records", folha);
    expect(daFolha).toMatchObject([
      { acao: "editar", valor_anterior: { descontos: 0 }, valor_novo: { employee_id: ficha, competencia: "2026-01", descontos: 100 } },
      { acao: "excluir", valor_anterior: { employee_id: ficha, descontos: 100 }, valor_novo: null },
    ]);
  }));

it("entrar no portal (último acesso) não enche a trilha", () =>
  emTransacao(async (db) => {
    const pessoa = await db.usuario({ papel: "gerente" });
    await limpar(db);
    await db.como(pessoa, (d) => d.linhas("update public.profiles set ultimo_acesso = now() where id = $1", [pessoa.id]));
    expect(await db.numero("select count(*) from public.audit_logs")).toBe(0);
  }));

it("só o servidor do portal e o próprio banco escrevem na trilha; ninguém muda nem apaga pela API", () =>
  emTransacao(async (db) => {
    const [admin, pessoa] = [await db.usuario({ papel: "admin" }), await db.usuario({ papel: "gerente" })];
    await limpar(db);
    const inserir = (quem: Usuario | "servico" | null, autor: string) =>
      db.como(quem, (d) => d.linhas("insert into public.audit_logs (user_id, acao, entidade) values ($1, 'editar', 'branches')", [autor]));
    for (const quem of [pessoa, admin]) await expect(inserir(quem, quem.id)).rejects.toThrow(/permission denied/);
    await inserir("servico", pessoa.id);
    expect(await db.linhas("select user_id, autor_id, autor_nome, autor_email, origem from public.audit_logs")).toEqual([
      { user_id: pessoa.id, autor_id: pessoa.id, autor_nome: "Teste gerente", autor_email: `${pessoa.id}@teste.local`, origem: null },
    ]);
    for (const sql of ["update public.audit_logs set acao = 'criar'", "delete from public.audit_logs", "truncate public.audit_logs"])
      await expect(db.como(admin, (d) => d.linhas(sql))).rejects.toThrow(/permission denied/);
    const lidas = (quem: Usuario) => db.como(quem, (d) => d.numero("select count(*) from public.audit_logs"));
    expect([await lidas(admin), await lidas(pessoa)]).toEqual([1, 0]);
  }));

it("excluir o usuário não apaga o nome dele do que ele fez, nem no que é de antes desta migração", () =>
  emTransacao(async (db) => {
    const filial = await db.filial();
    const [admin, saindo] = [await db.usuario({ papel: "admin" }), await db.usuario({ papel: "admin" })];
    await db.linhas("update public.profiles set nome = 'Pessoa que saiu' where id = $1", [saindo.id]);
    const ficha = await db.funcionario({ branchId: filial });
    await limpar(db);
    await db.linhas("insert into public.audit_logs (user_id, acao, entidade, registro_id) values ($1, 'editar', 'employees', $2)", [saindo.id, ficha]);
    await db.linhas("update public.audit_logs set autor_id = null, autor_nome = null, autor_email = null"); // como as linhas antigas
    await db.linhas("insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_novo) values ($1, 'editar', 'ponto_config_filial', $2::uuid, jsonb_build_object('branch_id', $2::uuid))", [saindo.id, filial]);
    await excluir(db, saindo);

    expect(await db.linhas("select user_id, autor_id, autor_nome from public.audit_logs where entidade in ('employees', 'ponto_config_filial')")).toEqual(
      Array(2).fill({ user_id: null, autor_id: saindo.id, autor_nome: "Pessoa que saiu" }),
    );
    const autores = (sql: string, valores: unknown[]) => db.como(admin, async (d) => (await d.linhas<{ autor: string }>(sql, valores)).map((l) => l.autor));
    expect(await autores("select autor from public.rh_historico_funcionario($1)", [ficha])).toEqual(["Pessoa que saiu"]);
    expect(await autores("select autor from public.ponto_auditoria($1, null, null, null, 50, 1)", [filial])).toEqual(["Pessoa que saiu"]);
    // a própria exclusão também fica registrada pelo banco
    expect(await doBanco(db, "profiles", saindo.id)).toMatchObject([{ acao: "excluir", valor_anterior: { nome: "Pessoa que saiu", papel: "admin" } }]);
  }));

it("o histórico do funcionário mostra cada mudança uma vez só", () =>
  emTransacao(async (db) => {
    const rh = await db.usuario({ papel: "rh" });
    const ficha = await db.funcionario({ branchId: await db.filial() });
    await limpar(db);
    const salario = await db.valor<string>("insert into public.employee_salaries (employee_id, salario, vigencia_inicio) values ($1, 1000, '2026-01-01') returning id", [ficha]);
    await db.linhas("insert into public.audit_logs (user_id, acao, entidade, registro_id) values ($1, 'criar', 'employee_salaries', $2)", [rh.id, ficha]); // o registro da tela
    expect(await doBanco(db, "employee_salaries", salario)).toHaveLength(1);
    expect(await db.como(rh, (d) => d.linhas("select autor, acao from public.rh_historico_funcionario($1)", [ficha]))).toEqual([{ autor: "Teste rh", acao: "criar" }]);
  }));
