import { createHmac, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { agruparPorDia, type Marcacao, type TipoMarcacao } from "@/lib/ponto/calculo";
import { conexao, emTransacao, type Banco, type Papel, type Usuario } from "../apoio/banco";

const PIN = "4826";
type Registro = { id?: string; tipo?: TipoMarcacao; erro?: string };
type Pessoa = { id: string; nome: string; qtd_hoje: number; ultima: { tipo: TipoMarcacao } | null; repetidas?: Pessoa[] };

const identificar = (db: Banco, quem: Usuario, filial: string, matricula: string) => db.como(quem, (c) => c.valor<Pessoa | null>("select public.ponto_relogio_identificar($1, $2)", [filial, matricula]));
const registrar = (db: Banco, quem: Usuario, func: string, filial: string | null, o: { tipo?: string; pin?: string } = {}) =>
  db.como(quem, (c) => c.valor<Registro>("select public.ponto_registrar($1, $2, 'relogio_pin', $3, 'aparelho', '192.0.2.1', null, null, null, $4)", [func, o.tipo ?? null, o.pin ?? PIN, filial]));
const marcacao = (db: Banco, id: string | undefined) => db.linhas("select * from public.ponto_marcacoes where id = $1", [id]).then((l) => l[0]);
/** Grava uma marcação já feita. `quando` é uma expressão SQL ou um instante. */
const bateu = (db: Banco, func: string, tipo: TipoMarcacao, quando: string) =>
  db.linhas(`insert into public.ponto_marcacoes (employee_id, branch_id, momento, tipo, metodo) select id, ponto_filial_id, ${/^\d{4}-/.test(quando) ? `'${quando}'::timestamptz` : quando}, $2, 'relogio_pin' from public.employees where id = $1`, [func, tipo]);
const matriculaDe = (db: Banco, func: string) => db.valor<string>("select matricula from public.employees where id = $1", [func]);

async function loja(db: Banco) {
  const filial = await db.filial({ regional: `R${randomUUID().slice(0, 6)}` });
  const func = await db.funcionario({ branchId: filial });
  await db.linhas("insert into public.ponto_pins (employee_id, pin_hash) values ($1, extensions.crypt($2, extensions.gen_salt('bf', 4)))", [func, PIN]);
  return { filial, func, matricula: await matriculaDe(db, func), relogio: await db.usuario({ papel: "relogio", branchId: filial }) };
}

describe("quem opera o relógio", () => {
  it("o login do relógio atende a filial dele, e a filial do relógio é sempre a do login", () =>
    emTransacao(async (db) => {
      const { filial, func, matricula, relogio } = await loja(db);
      const outra = await db.filial();
      expect((await identificar(db, relogio, filial, matricula))?.id).toBe(func);
      const m = await marcacao(db, (await registrar(db, relogio, func, outra)).id);
      expect(m).toMatchObject({ relogio_branch_id: filial, registrado_por: relogio.id, sessao_relogio: "relogio", pelo_portal: false });

      const relogioDeOutra = await db.usuario({ papel: "relogio", branchId: outra });
      expect(await identificar(db, relogioDeOutra, filial, matricula)).toBeNull();
      await expect(registrar(db, relogioDeOutra, func, filial)).rejects.toThrow("não atende a filial");
    }));

  it.each<[Papel, string]>([
    ["usuario", "da filial"],
    ["manutencao", "da filial"],
    ["ti", "que vê todas as filiais"],
    ["financeiro", "que vê todas as filiais"],
  ])("%s %s não identifica nem registra pelo relógio", (papel) =>
    emTransacao(async (db) => {
      const { filial, func, matricula } = await loja(db);
      const pessoa = await db.usuario({ papel, branchId: filial });
      expect(await identificar(db, pessoa, filial, matricula)).toBeNull();
      await expect(registrar(db, pessoa, func, filial)).rejects.toThrow("não atende a filial");
      await expect(registrar(db, pessoa, func, null)).rejects.toThrow("não atende a filial");
      expect(await db.numero("select count(*) from public.ponto_marcacoes where employee_id = $1", [func])).toBe(0);
    }));

  it.each<Papel>(["admin", "diretor_geral", "rh", "gerente", "lider_loja", "coordenador"])("%s continua abrindo o relógio pela tela", (papel) =>
    emTransacao(async (db) => {
      const { filial, func, matricula } = await loja(db);
      const regional = await db.valor<string>("select regional from public.branches where id = $1", [filial]);
      const gestor = await db.usuario({ papel, branchId: papel === "coordenador" ? null : filial, regional: papel === "coordenador" ? regional : null, adminSistema: papel === "diretor_geral" });
      expect((await identificar(db, gestor, filial, matricula))?.id).toBe(func);
      expect(await marcacao(db, (await registrar(db, gestor, func, filial)).id)).toMatchObject({ relogio_branch_id: filial, registrado_por: gestor.id, sessao_relogio: "gestor" });
      // a outra filial, que ele não vê, continua fechada
      if (papel === "gerente" || papel === "lider_loja" || papel === "coordenador") {
        const la = await loja(db);
        expect(await identificar(db, gestor, la.filial, la.matricula)).toBeNull();
        await expect(registrar(db, gestor, la.func, la.filial)).rejects.toThrow("não atende a filial");
        await expect(registrar(db, gestor, la.func, filial)).rejects.toThrow("não atende a filial");
      }
    }));

  it("quem teve a tela do relógio liberada também abre", () =>
    emTransacao(async (db) => {
      const { filial, func, matricula } = await loja(db);
      const pessoa = await db.usuario({ papel: "marketing", branchId: filial });
      expect(await identificar(db, pessoa, filial, matricula)).toBeNull();
      await db.linhas("insert into public.acesso_telas (user_id, rota) values ($1, '/ponto/relogio')", [pessoa.id]);
      expect((await identificar(db, pessoa, filial, matricula))?.id).toBe(func);
      expect((await registrar(db, pessoa, func, filial)).id).toBeTruthy();
    }));

  it("o pessoal do escritório continua batendo em qualquer relógio", () =>
    emTransacao(async (db) => {
      const { filial, relogio } = await loja(db);
      const escritorio = await loja(db);
      await db.linhas("update public.branches set ponto_qualquer_filial = true where id = $1", [escritorio.filial]);
      expect((await identificar(db, relogio, filial, escritorio.matricula))?.id).toBe(escritorio.func);
      expect(await marcacao(db, (await registrar(db, relogio, escritorio.func, filial)).id)).toMatchObject({ branch_id: escritorio.filial, relogio_branch_id: filial });
    }));

  it("o que passa pelo servidor do portal fica marcado, e só o servidor grava assim", () =>
    emTransacao(async (db) => {
      const { filial, func, relogio } = await loja(db);
      const sql = "select public.ponto_registrar_servidor($1, $2, null, $3, 'aparelho', '192.0.2.1', $4)";
      await expect(db.como(relogio, (c) => c.valor(sql, [relogio.id, func, PIN, filial]))).rejects.toThrow("permission denied");
      const r = await db.como("servico", (c) => c.valor<Registro>(sql, [relogio.id, func, PIN, filial]));
      expect(await marcacao(db, r.id)).toMatchObject({ registrado_por: relogio.id, sessao_relogio: "relogio", pelo_portal: true });
      const estranho = await db.usuario({ papel: "usuario", branchId: filial });
      await expect(db.como("servico", (c) => c.valor(sql, [estranho.id, func, PIN, filial]))).rejects.toThrow("não atende a filial");
      await expect(db.linhas("update public.ponto_marcacoes set pelo_portal = false where id = $1", [r.id])).rejects.toThrow("não se altera");
    }));

  it("PIN repetido ou em sequência é recusado também no banco", () =>
    emTransacao(async (db) => {
      const { func } = await loja(db);
      const rh = await db.usuario({ papel: "rh" });
      const definir = (pin: string | null) => db.como(rh, (c) => c.linhas("select public.ponto_definir_pin($1, $2)", [func, pin]));
      for (const pin of ["1111", "000000", "1234", "456789", "9876", "3210"]) await expect(definir(pin), pin).rejects.toThrow("PIN fácil demais");
      for (const pin of ["12", "12345678", "12a4", null]) await expect(definir(pin), String(pin)).rejects.toThrow("de 4 a 6 números");
      await definir("4827");
      expect(await db.valor("select pin_hash = extensions.crypt('4827', pin_hash) from public.ponto_pins where employee_id = $1", [func])).toBe(true);
    }));
});

describe("digital no relógio", () => {
  async function comDigital(db: Banco) {
    const l = await loja(db);
    const rh = await db.usuario({ papel: "rh" });
    await db.como(rh, (c) => c.linhas("select public.ponto_cadastrar_digital($1, 2::smallint, $2, 'leitor de teste')", [l.func, "QUJD".repeat(8)]));
    const leitor = await db.como(l.relogio, (c) => c.valor<{ id: string; segredo: string }>("select public.ponto_leitor_garantir($1, null, 'Relógio')", [l.filial]));
    const abrir = (quem: Usuario) => db.como(quem, (c) => c.valor<{ desafio: string; nonce: string; digitais: unknown[] }>("select public.ponto_digital_iniciar_filial($1, $2)", [l.filial, leitor.id]));
    const assinar = (d: { desafio: string; nonce: string }) => createHmac("sha256", leitor.segredo).update(`${d.desafio}|${d.nonce}|${l.func}|2`).digest("hex");
    const quemE = (quem: Usuario, d: { desafio: string }, assinatura: string) => db.como(quem, (c) => c.valor<Pessoa & { erro?: string }>("select public.ponto_digital_identificar($1, $2, 2::smallint, $3)", [d.desafio, l.func, assinatura]));
    const baterPor = (quem: Usuario, d: { desafio: string }, assinatura: string) =>
      db.como(quem, (c) => c.valor<Registro>("select public.ponto_registrar_digital($1, 2::smallint, $2, null, 'aparelho', '192.0.2.1')", [d.desafio, assinatura]));
    return { ...l, segredo: leitor.segredo, abrir, assinar, quemE, baterPor };
  }

  it("o relógio da filial lê, identifica e registra", () =>
    emTransacao(async (db) => {
      const { func, filial, relogio, abrir, assinar, quemE, baterPor } = await comDigital(db);
      const d = await abrir(relogio);
      expect(d.digitais).toHaveLength(1);
      expect(await quemE(relogio, d, assinar(d))).toMatchObject({ id: func, qtd_hoje: 0, ultima: null });
      const r = await baterPor(relogio, d, assinar(d));
      expect(await marcacao(db, r.id)).toMatchObject({ tipo: "entrada", metodo: "biometria", relogio_branch_id: filial, sessao_relogio: "relogio", pelo_portal: false });
      const outro = await abrir(relogio);
      expect(await quemE(relogio, outro, assinar(outro))).toMatchObject({ qtd_hoje: 1, ultima: { tipo: "entrada" } });
      await expect(baterPor(relogio, outro, assinar(outro))).rejects.toThrow("menos de 1 minuto");
    }));

  it("a digital cadastrada uma vez, na filial da pessoa, vale no relógio de outra filial quando a unidade dela está ligada", () =>
    emTransacao(async (db) => {
      const { func, filial } = await comDigital(db);
      const la = await comDigital(db);
      const leitura = async () => {
        const d = await la.abrir(la.relogio);
        const assinatura = createHmac("sha256", la.segredo).update(`${d.desafio}|${d.nonce}|${func}|2`).digest("hex");
        return { d, assinatura, achou: await db.como(la.relogio, (c) => c.valor<Pessoa & { erro?: string }>("select public.ponto_digital_identificar($1, $2, 2::smallint, $3)", [d.desafio, func, assinatura])) };
      };
      const antes = await leitura();
      expect(antes.d.digitais).toHaveLength(1);
      expect(antes.achou.erro).toContain("Não foi possível confirmar");
      await db.linhas("update public.branches set ponto_qualquer_filial = true where id = $1", [filial]);
      const depois = await leitura();
      expect(depois.d.digitais).toHaveLength(2);
      expect(depois.achou.id).toBe(func);
      const r = await la.baterPor(la.relogio, depois.d, depois.assinatura);
      expect(await marcacao(db, r.id)).toMatchObject({ employee_id: func, metodo: "biometria", branch_id: filial, relogio_branch_id: la.filial });
    }));

  it("quem não opera o relógio não abre a leitura, não identifica e não registra", () =>
    emTransacao(async (db) => {
      const { filial, relogio, abrir, assinar, quemE, baterPor } = await comDigital(db);
      const pessoa = await db.usuario({ papel: "usuario", branchId: filial });
      await expect(abrir(pessoa)).rejects.toThrow("não atende esta filial");
      const d = await abrir(relogio);
      await expect(quemE(pessoa, d, assinar(d))).rejects.toThrow("não atende a filial");
      await quemE(relogio, d, assinar(d));
      await expect(baterPor(pessoa, d, assinar(d))).rejects.toThrow("não atende a filial");
    }));
});

describe("turno da noite", () => {
  it("quem saiu do turno da noite hoje cedo começa um dia novo: o relógio sugere a 1ª entrada", () =>
    emTransacao(async (db) => {
      const { filial, func, matricula, relogio } = await loja(db);
      const hoje = "(date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')";
      await bateu(db, func, "entrada", `${hoje} - interval '8 hours'`);
      await bateu(db, func, "saida", `${hoje} + least((now() - ${hoje}) / 2, interval '6 hours')`);
      expect(await identificar(db, relogio, filial, matricula)).toMatchObject({ qtd_hoje: 0, ultima: { tipo: "saida" } });
      expect((await registrar(db, relogio, func, filial)).tipo).toBe("entrada");
    }));

  const dia = (db: Banco, func: string, agora: string) => db.linhas<{ dia: string; qtd: number; ultimo_tipo: string | null }>("select dia::text, qtd, ultimo_tipo from private.ponto_dia_corrente($1, $2)", [func, agora]).then((l) => l[0]);

  it("depois da meia-noite a contagem continua no turno aberto, até 16 horas do começo dele", () =>
    emTransacao(async (db) => {
      const { func } = await loja(db);
      expect(await dia(db, func, "2026-03-10T10:00:00-03:00")).toEqual({ dia: "2026-03-10", qtd: 0, ultimo_tipo: null });
      await bateu(db, func, "entrada", "2026-03-10T21:58:00-03:00");
      expect(await dia(db, func, "2026-03-11T02:00:00-03:00")).toEqual({ dia: "2026-03-10", qtd: 1, ultimo_tipo: "entrada" });
      await bateu(db, func, "intervalo_inicio", "2026-03-11T02:00:00-03:00");
      await bateu(db, func, "intervalo_fim", "2026-03-11T03:00:00-03:00");
      expect(await dia(db, func, "2026-03-11T06:01:00-03:00")).toEqual({ dia: "2026-03-10", qtd: 3, ultimo_tipo: "intervalo_fim" });
      // 16 horas depois do começo do turno já é outro dia: a pessoa esqueceu de marcar a saída
      expect(await dia(db, func, "2026-03-11T13:58:00-03:00")).toMatchObject({ dia: "2026-03-10", qtd: 3 });
      expect(await dia(db, func, "2026-03-11T13:59:00-03:00")).toMatchObject({ dia: "2026-03-11", qtd: 0 });
      await bateu(db, func, "saida", "2026-03-11T06:02:00-03:00");
      expect(await dia(db, func, "2026-03-11T06:03:00-03:00")).toEqual({ dia: "2026-03-11", qtd: 0, ultimo_tipo: "saida" });
      expect(await dia(db, func, "2026-03-11T21:50:00-03:00")).toEqual({ dia: "2026-03-11", qtd: 0, ultimo_tipo: "saida" });
      expect(await dia(db, func, "2026-03-12T08:00:00-03:00")).toEqual({ dia: "2026-03-12", qtd: 0, ultimo_tipo: null });
    }));

  it("o dia de trabalho do banco é o mesmo do espelho", () =>
    emTransacao(async (db) => {
      const { func } = await loja(db);
      const TIPOS: TipoMarcacao[] = ["entrada", "intervalo_inicio", "intervalo_fim", "saida", "entrada_extra", "saida_extra"];
      // sequência misturada, com turnos que atravessam a noite, saída esquecida e segundos no limite das 16 horas
      let semente = 7;
      const sorteio = (n: number) => (semente = (semente * 48_271) % 2_147_483_647) % n;
      let t = Date.parse("2026-05-01T05:00:00-03:00");
      const ms: Marcacao[] = [];
      for (let i = 0; i < 400; i++) {
        t += [30, 65, 240, 485, 960, 1500][sorteio(6)] * 60_000 + sorteio(60) * 1000;
        ms.push({ id: randomUUID(), momento: new Date(t).toISOString(), tipo: TIPOS[sorteio(6)], metodo: "relogio_pin", origem: "registro", anulada: sorteio(12) === 0 });
      }
      await db.linhas(
        "insert into public.ponto_marcacoes (id, employee_id, branch_id, momento, tipo, metodo, anulada) select x.id, e.id, e.ponto_filial_id, x.momento, x.tipo, 'relogio_pin', x.anulada from jsonb_to_recordset($2::jsonb) x(id uuid, momento timestamptz, tipo text, anulada boolean), public.employees e where e.id = $1",
        [func, JSON.stringify(ms)],
      );
      const doBanco = await db.linhas<{ momento: Date; dia: string }>("select momento, dia::text from private.ponto_turnos($1, '2026-05-01', '2028-01-01') order by momento", [func]);
      const doEspelho = [...agruparPorDia(ms)].flatMap(([data, l]) => l.map((m) => ({ momento: m.momento, dia: data }))).sort((a, b) => a.momento.localeCompare(b.momento));
      expect(doBanco.map((l) => ({ momento: l.momento.toISOString(), dia: l.dia }))).toEqual(doEspelho);
      expect(doEspelho.length).toBeGreaterThan(300);
    }));
});

describe("mesma matrícula para duas pessoas", () => {
  it("o relógio devolve as duas para a pessoa dizer quem é, em vez de escolher uma", () =>
    emTransacao(async (db) => {
      const { filial, func, matricula, relogio } = await loja(db);
      const folha = await db.filial();
      const colega = await db.funcionario({ branchId: folha, nome: "Colega de outra folha" });
      const desligado = await db.funcionario({ branchId: await db.filial(), nome: "Quem já saiu", status: "desligado" });
      await db.linhas("update public.employees set matricula = $1, ponto_branch_id = $2 where id = any($3::uuid[])", [matricula, filial, [colega, desligado]]);
      const r = await identificar(db, relogio, filial, ` ${matricula} `);
      expect(r?.repetidas?.map((p) => p.id).sort()).toEqual([func, colega].sort());
      expect(r?.id).toBe(r?.repetidas?.[0].id);
      expect(r?.repetidas?.every((p) => typeof p.qtd_hoje === "number" && !!p.nome)).toBe(true);

      await db.linhas("update public.employees set matricula = matricula || 'x' where id = $1", [colega]);
      expect(await identificar(db, relogio, filial, matricula)).toMatchObject({ id: func });
      expect((await identificar(db, relogio, filial, matricula))?.repetidas).toBeUndefined();
      expect(await identificar(db, relogio, filial, "")).toBeNull();
    }));
});

describe("duas chamadas ao mesmo tempo", () => {
  /** Prepara de verdade (as duas conexões precisam enxergar), roda e apaga tudo o que gravou. */
  async function aoMesmoTempo(fn: (o: { a: Banco; b: Banco; func: string; filial: string; relogio: Usuario }) => Promise<void>) {
    const [um, dois] = [await conexao(), await conexao()];
    const { db } = um;
    await db.linhas("begin");
    const l = await loja(db);
    const empresa = await db.valor<string>("select organization_id from public.branches where id = $1", [l.filial]);
    await db.linhas("commit");
    try {
      await fn({ a: db, b: dois.db, ...l });
    } finally {
      for (const c of [db, dois.db]) await c.linhas("rollback");
      await db.linhas("begin");
      await db.linhas("alter table public.ponto_marcacoes disable trigger user");
      await db.linhas("delete from public.ponto_marcacoes where employee_id = $1", [l.func]);
      await db.linhas("alter table public.ponto_marcacoes enable trigger user");
      await db.linhas("delete from public.audit_logs where user_id = $1 or registro_id = any($2::uuid[]) or valor_novo ->> 'employee_id' = $3", [l.relogio.id, [l.func, l.filial], l.func]);
      await db.linhas("delete from public.ponto_pins where employee_id = $1", [l.func]);
      await db.linhas("delete from public.employees where id = $1", [l.func]);
      await db.linhas("delete from auth.users where id = $1", [l.relogio.id]);
      await db.linhas("delete from public.branches where id = $1", [l.filial]);
      await db.linhas("delete from public.organizations where id = $1", [empresa]);
      await db.linhas("commit");
      await um.fechar();
      await dois.fechar();
    }
  }
  const espera = (ms: number) => new Promise((f) => setTimeout(f, ms));

  it("a segunda marcação espera a primeira e é recusada como repetida", () =>
    aoMesmoTempo(async ({ a, b, func, filial, relogio }) => {
      await a.linhas("begin");
      await b.linhas("begin");
      expect((await registrar(a, relogio, func, filial)).id).toBeTruthy();
      let acabou = false;
      const segunda = registrar(b, relogio, func, filial).then(
        (r) => ((acabou = true), r),
        (e: Error) => ((acabou = true), { erro: e.message }),
      );
      await espera(400);
      expect(acabou).toBe(false);
      await a.linhas("commit");
      expect((await segunda).erro).toContain("menos de 1 minuto");
      await b.linhas("commit");
      expect(await a.numero("select count(*) from public.ponto_marcacoes where employee_id = $1", [func])).toBe(1);
    }));

  it("tentativas de PIN em paralelo contam uma a uma", () =>
    aoMesmoTempo(async ({ a, b, func, filial, relogio }) => {
      await a.linhas("begin");
      await b.linhas("begin");
      expect((await registrar(a, relogio, func, filial, { pin: "0001" })).erro).toContain("Restam 4");
      const segunda = registrar(b, relogio, func, filial, { pin: "0002" });
      await espera(200);
      await a.linhas("commit");
      expect((await segunda).erro).toContain("Restam 3");
    }));
});
