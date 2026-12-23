import { describe, expect, it } from "vitest";
import { emTransacao, type Banco, type Usuario } from "../apoio/banco";

const OUT = "2026-10-01";
const NOV = "2026-11-01";
const MOTIVO = "Acerto pedido pelo RH";

async function loja(db: Banco) {
  const filial = await db.filial();
  return { filial, func: await db.funcionario({ branchId: filial }), rh: await db.usuario({ papel: "rh" }), admin: await db.usuario({ papel: "admin" }), gerente: await db.usuario({ papel: "gerente", branchId: filial }) };
}

type Foto = { employee_id: string; dados: unknown };
/** Fecha o mês. Sem `fotos` é a chamada do código de antes (quatro valores). */
const fechar = (db: Banco, quem: Usuario, filial: string, competencia: string, saldos: { employee_id: string; minutos: number }[] = [], fotos?: Foto[]) =>
  db.como(quem, (c) =>
    fotos
      ? c.valor<string>("select public.ponto_fechar_mes(p_competencia => $1, p_branch => $2, p_resumo => '{}', p_saldos => $3, p_espelhos => $4)", [competencia, filial, JSON.stringify(saldos), JSON.stringify(fotos)])
      : c.valor<string>("select public.ponto_fechar_mes(p_competencia => $1, p_branch => $2, p_resumo => '{}', p_saldos => $3)", [competencia, filial, JSON.stringify(saldos)]),
  );
const reabrir = (db: Banco, admin: Usuario, id: string) => db.como(admin, (c) => c.linhas("select public.ponto_reabrir_mes($1, 'Teste')", [id]));

const ausencia = (db: Banco, quem: Usuario, func: string, inicio: string, fim: string, tipo = "ferias") =>
  db.como(quem, (c) => c.valor<string>("insert into public.ponto_ausencias (employee_id, tipo, inicio, fim, registrado_por) values ($1, $2, $3, $4, $5) returning id", [func, tipo, inicio, fim, quem.id]));
const mudarAusencia = (db: Banco, quem: Usuario, id: string, campos: string, valores: unknown[]) => db.como(quem, (c) => c.atingiu(`update public.ponto_ausencias set ${campos} where id = $1`, [id, ...valores]));

describe("trava do mês fechado", () => {
  it("mudar a data não tira nada de um mês fechado, nem põe", () =>
    emTransacao(async (db) => {
      const { filial, func, rh } = await loja(db);
      const falta = await ausencia(db, rh, func, "2026-10-05", "2026-10-06", "atestado");
      const depois = await ausencia(db, rh, func, "2026-11-20", "2026-11-21", "atestado");
      await db.como(rh, (c) => c.linhas("insert into public.ponto_programacao (employee_id, data, folga, definido_por) values ($1, '2026-10-12', true, $2), ($1, '2026-11-15', true, $2)", [func, rh.id]));
      await fechar(db, rh, filial, OUT);

      await expect(mudarAusencia(db, rh, falta, "inicio = $2, fim = $3", ["2026-11-05", "2026-11-06"])).rejects.toThrow("Ponto de 10/2026 fechado");
      await expect(mudarAusencia(db, rh, depois, "inicio = $2", ["2026-10-31"])).rejects.toThrow("Ponto de 10/2026 fechado");
      const mover = (de: string, para: string) => db.como(rh, (c) => c.atingiu("update public.ponto_programacao set data = $3 where employee_id = $1 and data = $2", [func, de, para]));
      await expect(mover("2026-10-12", "2026-11-12")).rejects.toThrow("Ponto de 10/2026 fechado");
      await expect(mover("2026-11-15", "2026-10-15")).rejects.toThrow("Ponto de 10/2026 fechado");
      expect(await mover("2026-11-15", "2026-11-16")).toBe(1);
      expect(await mudarAusencia(db, rh, depois, "inicio = $2, fim = $3", ["2026-11-22", "2026-11-23"])).toBe(1);
    }));

  it("ausência que termina num mês fechado, ou passa por ele, é recusada", () =>
    emTransacao(async (db) => {
      const { filial, func, rh } = await loja(db);
      await fechar(db, rh, filial, NOV);
      await expect(ausencia(db, rh, func, "2026-10-30", "2026-11-02")).rejects.toThrow("Ponto de 11/2026 fechado");
      await expect(ausencia(db, rh, func, "2026-10-30", "2026-12-02")).rejects.toThrow("Ponto de 11/2026 fechado");
      await expect(ausencia(db, rh, func, "2026-11-30", "2026-12-02")).rejects.toThrow("Ponto de 11/2026 fechado");
      expect(await ausencia(db, rh, func, "2026-10-20", "2026-10-31")).toBeTruthy();
    }));

  it("férias que começaram no mês fechado podem ser encurtadas no trecho aberto", () =>
    emTransacao(async (db) => {
      const { filial, func, rh, gerente } = await loja(db);
      const ferias = await ausencia(db, rh, func, "2026-10-20", "2026-11-18");
      await fechar(db, rh, filial, OUT);

      expect(await mudarAusencia(db, rh, ferias, "fim = $2", ["2026-11-09"])).toBe(1);
      expect(await mudarAusencia(db, gerente, ferias, "fim = $2", ["2026-11-10"])).toBe(1);
      expect(await mudarAusencia(db, rh, ferias, "fim = $2", ["2026-10-31"])).toBe(1);
      for (const fim of ["2026-10-30", "2026-10-20"]) await expect(mudarAusencia(db, rh, ferias, "fim = $2", [fim]), fim).rejects.toThrow("Ponto de 10/2026 fechado");
      await expect(mudarAusencia(db, rh, ferias, "inicio = $2", ["2026-10-21"])).rejects.toThrow("Ponto de 10/2026 fechado");
      // o dia fechado muda de tipo, de texto ou de pessoa: também é mudança no mês fechado
      await expect(mudarAusencia(db, rh, ferias, "tipo = $2", ["licenca"])).rejects.toThrow("Ponto de 10/2026 fechado");
      await expect(mudarAusencia(db, rh, ferias, "observacao = $2", ["outra"])).rejects.toThrow("Ponto de 10/2026 fechado");
      const outro = await db.funcionario({ branchId: await db.filial() });
      await expect(mudarAusencia(db, rh, ferias, "employee_id = $2", [outro])).rejects.toThrow("Ponto de 10/2026 fechado");
      await expect(db.como(rh, (c) => c.atingiu("delete from public.ponto_ausencias where id = $1", [ferias]))).rejects.toThrow("Ponto de 10/2026 fechado");
      expect(await db.linhas("select tipo, inicio::text, fim::text from public.ponto_ausencias where id = $1", [ferias])).toEqual([{ tipo: "ferias", inicio: "2026-10-20", fim: "2026-10-31" }]);
    }));

  it("quem mudou de filial continua travado pelo fechamento que lançou o saldo dela", () =>
    emTransacao(async (db) => {
      const { filial, func, rh } = await loja(db);
      const semSaldo = await db.funcionario({ branchId: filial });
      const nova = await db.filial();
      await fechar(db, rh, filial, OUT, [{ employee_id: func, minutos: 60 }], [{ employee_id: semSaldo, dados: { versao: 1, dias: [] } }]);
      await db.linhas("update public.employees set branch_id = $2 where id = any($1::uuid[])", [[func, semSaldo], nova]);
      for (const pessoa of [func, semSaldo]) await expect(ausencia(db, rh, pessoa, "2026-10-05", "2026-10-06")).rejects.toThrow("Ponto de 10/2026 fechado");
      await expect(db.como(rh, (c) => c.linhas("insert into public.ponto_banco_movimentos (employee_id, data, minutos, tipo, registrado_por) values ($1, '2026-10-20', 30, 'ajuste', $2)", [func, rh.id]))).rejects.toThrow("Ponto de 10/2026 fechado");
      expect(await ausencia(db, rh, func, "2026-11-05", "2026-11-06")).toBeTruthy();
      // quem já era da filial nova não foi contado no fechamento da outra
      const vizinho = await db.funcionario({ branchId: nova });
      expect(await ausencia(db, rh, vizinho, "2026-10-05", "2026-10-06")).toBeTruthy();
    }));

  it("mês reaberto volta a aceitar", () =>
    emTransacao(async (db) => {
      const { filial, func, rh, admin } = await loja(db);
      const id = await fechar(db, rh, filial, OUT, [{ employee_id: func, minutos: 60 }]);
      await expect(ausencia(db, rh, func, "2026-10-05", "2026-10-06")).rejects.toThrow("Ponto de 10/2026 fechado");
      await reabrir(db, admin, id);
      expect(await ausencia(db, rh, func, "2026-10-05", "2026-10-06")).toBeTruthy();
    }));

  it("justificativa que passa por um mês fechado: só o administrador decide, com motivo", () =>
    emTransacao(async (db) => {
      const { filial, func, rh, admin } = await loja(db);
      const pedir = (inicio: string, fim: string) =>
        db.valor<string>("insert into public.ponto_justificativas (employee_id, branch_id, inicio, fim, motivo_tipo, motivo) values ($1, $2, $3, $4, 'atestado_medico', 'Atestado de teste') returning id", [func, filial, inicio, fim]);
      const decidir = (quem: Usuario, id: string, motivo: string | null) => db.como(quem, (c) => c.linhas("select public.ponto_decidir_justificativa($1, 'abonar', null, $2)", [id, motivo]));
      // 31 dias a partir de 31/01 tocam três meses: o do meio também conta
      const longa = await pedir("2026-01-31", "2026-03-02");
      const curta = await pedir("2026-04-02", "2026-04-03");
      await fechar(db, rh, filial, "2026-02-01");
      await expect(decidir(rh, longa, MOTIVO)).rejects.toThrow("só o administrador decide");
      await expect(decidir(admin, longa, null)).rejects.toThrow("informando o motivo");
      await decidir(admin, longa, MOTIVO);
      expect(await db.numero("select count(*) from public.ponto_ausencias where employee_id = $1 and inicio = '2026-01-31' and fim = '2026-03-02'", [func])).toBe(1);
      // a exceção vale só para aquela decisão
      await expect(ausencia(db, admin, func, "2026-02-10", "2026-02-10")).rejects.toThrow("Ponto de 02/2026 fechado");
      await decidir(rh, curta, null);
    }));
});

describe("turno que vira o mês", () => {
  /** Entrou às 22:00 de 31/10, com outubro fechado. */
  async function noturno(db: Banco, comSaida: boolean) {
    const l = await loja(db);
    const bateu = (tipo: string, quando: string) =>
      db.valor<string>("insert into public.ponto_marcacoes (employee_id, branch_id, momento, tipo, metodo) values ($1, $2, $3::timestamptz, $4, 'relogio_pin') returning id", [l.func, l.filial, quando, tipo]);
    await bateu("entrada", "2026-10-31 22:00-03");
    const saida = comSaida ? await bateu("saida", "2026-11-01 06:00-03") : null;
    return { ...l, bateu, saida, fechamento: await fechar(db, l.rh, l.filial, OUT) };
  }
  const corrigir = (db: Banco, quem: Usuario, func: string, o: { acao: string; data?: string; tipo?: string; marcacao?: string | null; horario?: string; motivoFechado?: string }) =>
    db.como(quem, (c) =>
      c.valor<string>("select public.ponto_ajuste_direto($1, $2, $3, $4, $5, $6::timestamptz, 'esqueci_saida', 'Ajuste de teste', $7)", [func, o.data ?? "2026-11-01", o.acao, o.tipo ?? null, o.marcacao ?? null, o.horario ?? null, o.motivoFechado ?? null]),
    );
  const doTurno = "do turno que começou em 31/10/2026";
  const validas = (db: Banco, func: string) => db.linhas<{ h: string }>("select to_char(momento at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') h from public.ponto_marcacoes where employee_id = $1 and not anulada order by momento", [func]).then((l) => l.map((x) => x.h));

  it("incluir a saída do dia 1º muda o dia 31, que está fechado: só o administrador, com motivo", () =>
    emTransacao(async (db) => {
      const { func, rh, admin } = await noturno(db, false);
      const saida = { acao: "incluir", tipo: "saida", horario: "2026-11-01 06:00-03" };
      await expect(corrigir(db, rh, func, saida)).rejects.toThrow(doTurno);
      await expect(corrigir(db, rh, func, { ...saida, motivoFechado: MOTIVO })).rejects.toThrow(doTurno);
      await expect(corrigir(db, admin, func, saida)).rejects.toMatchObject({ code: "P0001", hint: "motivo_fechado" });
      await corrigir(db, admin, func, { ...saida, motivoFechado: MOTIVO });
      expect(await validas(db, func)).toEqual(["31/10 22:00", "01/11 06:00"]);
      expect(await db.valor("select a.valor_novo ->> 'motivo' from public.audit_logs a join public.ponto_marcacoes m on m.id = a.registro_id where m.employee_id = $1 and m.tipo = 'saida'", [func])).toBe(MOTIVO);
    }));

  it("anular ou corrigir a saída do dia 1º também", () =>
    emTransacao(async (db) => {
      const { func, rh, admin, saida } = await noturno(db, true);
      await expect(corrigir(db, rh, func, { acao: "anular", marcacao: saida })).rejects.toThrow(doTurno);
      await expect(corrigir(db, rh, func, { acao: "alterar", marcacao: saida, horario: "2026-11-01 06:30-03" })).rejects.toThrow(doTurno);
      await corrigir(db, admin, func, { acao: "alterar", marcacao: saida, horario: "2026-11-01 06:30-03", motivoFechado: MOTIVO });
      expect(await validas(db, func)).toEqual(["31/10 22:00", "01/11 06:30"]);
    }));

  it("aprovar o pedido do funcionário segue a mesma regra; recusar não mexe no mês fechado", () =>
    emTransacao(async (db) => {
      const { func, filial, rh, admin, gerente } = await noturno(db, false);
      const pedir = () =>
        db.valor<string>(
          "insert into public.ponto_ajustes (employee_id, branch_id, data, acao, tipo_marcacao, horario_solicitado, motivo_tipo, motivo) values ($1, $2, '2026-11-01', 'incluir', 'saida', '2026-11-01 06:00-03', 'esqueci_saida', 'Esqueci de marcar') returning id",
          [func, filial],
        );
      const decidir = (quem: Usuario, id: string, aprovar: boolean, motivo: string | null = null) => db.como(quem, (c) => c.linhas("select public.ponto_decidir_ajuste($1, $2, 'Resposta', $3)", [id, aprovar, motivo]));
      const pedido = await pedir();
      for (const quem of [rh, gerente, admin]) await expect(decidir(quem, pedido, true)).rejects.toThrow(doTurno);
      await decidir(admin, pedido, true, MOTIVO);
      expect(await validas(db, func)).toEqual(["31/10 22:00", "01/11 06:00"]);
      await decidir(gerente, await pedir(), false);
    }));

  it("o que é mesmo de novembro continua passando, com outubro fechado", () =>
    emTransacao(async (db) => {
      const { func, rh, bateu, saida } = await noturno(db, true);
      await corrigir(db, rh, func, { acao: "incluir", tipo: "entrada", horario: "2026-11-01 22:00-03" });
      await corrigir(db, rh, func, { acao: "incluir", tipo: "saida", horario: "2026-11-02 06:00-03" });
      // entrada esquecida depois do turno da noite: não encosta no dia 31
      await corrigir(db, rh, func, { acao: "incluir", tipo: "entrada", horario: "2026-11-01 13:00-03" });
      // a batida de verdade nunca é travada: a saída das 06:00 entra mesmo com outubro já fechado
      const outra = await noturno(db, false);
      expect(await outra.bateu("saida", "2026-11-01 06:00-03")).toBeTruthy();
      expect(await bateu("saida", "2026-11-01 17:00-03")).toBeTruthy();
      expect(saida).toBeTruthy();
    }));

  it("tirar a entrada do dia 1º que empurraria a saída para o dia 31 também é mudança em outubro", () =>
    emTransacao(async (db) => {
      const { func, rh, bateu } = await noturno(db, false);
      const entrada = await bateu("entrada", "2026-11-01 08:00-03");
      await bateu("saida", "2026-11-01 12:00-03");
      await expect(corrigir(db, rh, func, { acao: "anular", marcacao: entrada })).rejects.toThrow(doTurno);
      await corrigir(db, rh, func, { acao: "alterar", marcacao: entrada, horario: "2026-11-01 08:05-03" });
      expect(await validas(db, func)).toEqual(["31/10 22:00", "01/11 08:05", "01/11 12:00"]);
    }));
});

describe("foto do espelho no fechamento", () => {
  const foto = (func: string, trabalhado = 480) => ({ employee_id: func, dados: { versao: 1, dias: [{ data: "2026-10-05", trabalhado }] } });
  const guardadas = (db: Banco, quem: Usuario | null) => db.como(quem, (c) => c.linhas<{ employee_id: string; dados: { dias: { trabalhado: number }[] } }>("select employee_id, dados from public.ponto_fechamento_espelhos"));

  it("fica guardada com o fechamento e só quem vê o espelho da pessoa lê", () =>
    emTransacao(async (db) => {
      const { filial, func, rh, gerente } = await loja(db);
      const colega = await db.funcionario({ branchId: filial });
      await fechar(db, rh, filial, OUT, [], [foto(func), foto(colega), foto("00000000-0000-4000-8000-00000000dead")]);
      const dono = await db.usuario({ papel: "usuario", branchId: filial, employeeId: func });
      expect((await guardadas(db, rh)).length).toBe(2);
      expect((await guardadas(db, gerente)).length).toBe(2);
      expect((await guardadas(db, dono)).map((l) => l.employee_id)).toEqual([func]);
      expect(await guardadas(db, await db.usuario({ papel: "gerente", branchId: await db.filial() }))).toEqual([]);
      await expect(guardadas(db, null)).rejects.toThrow("permission denied");
      for (const sql of ["insert into public.ponto_fechamento_espelhos (fechamento_id, employee_id, competencia, dados) select id, $1::uuid, competencia, '{}' from public.ponto_fechamentos limit 1", "update public.ponto_fechamento_espelhos set dados = '{}' where employee_id = $1::uuid", "delete from public.ponto_fechamento_espelhos where employee_id = $1::uuid"]) {
        await expect(db.como(rh, (c) => c.linhas(sql, [func])), sql).rejects.toThrow("permission denied");
      }
    }));

  it("fechar de novo troca a foto, e a chamada do código antigo continua fechando", () =>
    emTransacao(async (db) => {
      const { filial, func, rh, admin } = await loja(db);
      const id = await fechar(db, rh, filial, OUT, [{ employee_id: func, minutos: 60 }], [foto(func, 480)]);
      expect(await db.valor("select competencia::text from public.ponto_fechamento_espelhos where employee_id = $1", [func])).toBe(OUT);
      await reabrir(db, admin, id);
      expect(await guardadas(db, rh)).toEqual([]);
      expect(await fechar(db, rh, filial, OUT, [{ employee_id: func, minutos: 30 }], [foto(func, 510)])).toBe(id);
      expect((await guardadas(db, rh)).map((l) => l.dados.dias[0].trabalhado)).toEqual([510]);
      expect(await db.numero("select sum(minutos) from public.ponto_banco_movimentos where employee_id = $1", [func])).toBe(30);
      // sem foto: o fechamento de antes, com quatro valores
      await reabrir(db, admin, id);
      await fechar(db, rh, filial, OUT, [{ employee_id: func, minutos: 45 }]);
      expect(await guardadas(db, rh)).toEqual([]);
      expect(await db.numero("select count(*) from public.ponto_fechamentos where id = $1 and status = 'fechado'", [id])).toBe(1);
    }));

  it("reabrir guarda a versão fechada: saldo, espelho, quem e por quê; cada reabertura é uma versão", () =>
    emTransacao(async (db) => {
      const { filial, func, rh, admin, gerente } = await loja(db);
      const semSaldo = await db.funcionario({ branchId: filial });
      const id = await fechar(db, rh, filial, OUT, [{ employee_id: func, minutos: 60 }], [foto(func, 480), foto(semSaldo, 400)]);
      await reabrir(db, admin, id);
      await fechar(db, rh, filial, OUT, [{ employee_id: func, minutos: 30 }]);
      await reabrir(db, admin, id);
      const ler = (quem: Usuario) =>
        db.como(quem, (c) =>
          c.linhas("select v.versao, v.motivo, v.fechado_por, v.reaberto_por, p.employee_id, p.minutos, (p.dados #>> '{dias,0,trabalhado}')::int trabalhado from public.ponto_fechamento_versoes v join public.ponto_fechamento_versao_pessoas p on p.versao_id = v.id order by v.versao, p.minutos desc"),
        );
      const base = { motivo: "Teste", fechado_por: rh.id, reaberto_por: admin.id };
      expect(await ler(rh)).toEqual([
        { ...base, versao: 1, employee_id: func, minutos: 60, trabalhado: 480 },
        { ...base, versao: 1, employee_id: semSaldo, minutos: 0, trabalhado: 400 },
        { ...base, versao: 2, employee_id: func, minutos: 30, trabalhado: null },
      ]);
      expect(await ler(gerente)).toEqual([]);
      expect(await db.numero("select count(*) from public.ponto_banco_movimentos where employee_id = $1", [func])).toBe(0);
      // reabrir o que já está aberto não cria versão
      await db.linhas("savepoint t");
      await expect(reabrir(db, admin, id)).rejects.toThrow("já reaberto");
      await db.linhas("rollback to savepoint t");
      expect(await db.numero("select count(*) from public.ponto_fechamento_versoes")).toBe(2);
      await expect(db.como(admin, (c) => c.linhas("delete from public.ponto_fechamento_versoes"))).rejects.toThrow("permission denied");
    }));

  it("só Administrador e RH fecham", () =>
    emTransacao(async (db) => {
      const { filial, func, gerente } = await loja(db);
      await expect(fechar(db, gerente, filial, OUT, [], [foto(func)])).rejects.toThrow("Só Administrador e RH fecham");
      await expect(db.como(null, (c) => c.linhas("select public.ponto_fechar_mes($1, $2, '{}', '[]')", [OUT, filial]))).rejects.toThrow("permission denied");
    }));
});
