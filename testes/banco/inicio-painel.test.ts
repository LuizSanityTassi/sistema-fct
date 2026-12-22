import { describe, expect, it } from "vitest";
import { asoDoFuncionario } from "@/lib/rh/aso";
import { vencimentoMinimoPendencias } from "@/lib/operacao";
import { hojeBrasil, somarDias } from "@/lib/validacao/datas";
import { emTransacao, type Banco } from "../apoio/banco";

const hoje = hojeBrasil();
type Linha = { conc_abertas: string; conc_vencidas: string; aso_vencidos: string };
const doPainel = async (db: Banco, filial: string) => {
  const admin = await db.usuario({ papel: "admin" });
  const [l] = await db.como(admin, (c) => c.linhas<Linha>("select conc_abertas, conc_vencidas, aso_vencidos from public.dashboard_filiais() where branch_id = $1", [filial]));
  return l && { abertas: Number(l.conc_abertas), vencidas: Number(l.conc_vencidas), aso: Number(l.aso_vencidos) };
};

describe("dashboard_filiais: o número do painel é o da lista", () => {
  it("conciliação: a que venceu até ontem não conta, como na tela de Pendências", () =>
    emTransacao(async (db) => {
      const filial = await db.filial();
      const pendencia = (i: number, dias: number, status = "pendente") =>
        db.linhas("insert into public.conc_pendencias (chave, problema, branch_id, valor, vencimento, status) values ($1, 'so_dda', $2, 10, $3, $4::public.conc_status_pendencia)", [`teste-painel-${filial}-${i}`, filial, somarDias(hoje, dias), status]);
      await pendencia(1, -3);
      await pendencia(2, -1);
      await pendencia(3, 0);
      await pendencia(4, 5, "em_analise");
      await pendencia(5, 5, "resolvido");
      const naLista = await db.numero("select count(*) from public.conc_pendencias where branch_id = $1 and status in ('pendente', 'em_analise') and vencimento >= $2", [filial, vencimentoMinimoPendencias()]);
      expect(naLista).toBe(2);
      expect(await doPainel(db, filial)).toMatchObject({ abertas: naLista, vencidas: 0 });
    }));

  it("filial que só tem conciliação vencida não entra no painel por causa dela", () =>
    emTransacao(async (db) => {
      const filial = await db.filial();
      await db.linhas("insert into public.conc_pendencias (chave, problema, branch_id, valor, vencimento) values ($1, 'so_dda', $2, 10, $3)", [`teste-painel-${filial}`, filial, somarDias(hoje, -1)]);
      expect(await doPainel(db, filial)).toBeUndefined();
    }));

  it("ASO: conta funcionário, não exame, e vale o de validade mais longa", () =>
    emTransacao(async (db) => {
      const filial = await db.filial();
      const pessoas: { status: string; validades: (string | null)[]; ativo?: boolean }[] = [
        { status: "ativo", validades: [somarDias(hoje, -400), somarDias(hoje, -30)] }, // dois exames vencidos: uma pessoa
        { status: "ativo", validades: [somarDias(hoje, -400), somarDias(hoje, 200)] }, // renovou: em dia
        { status: "ferias", validades: [somarDias(hoje, -1), null] }, // vencido, com outro sem validade
        { status: "ativo", validades: [null] }, // sem validade informada não é vencido
        { status: "ativo", validades: [hoje] }, // vence hoje
        { status: "desligado", validades: [somarDias(hoje, -10)] },
        { status: "ativo", validades: [somarDias(hoje, -10)], ativo: false }, // exame excluído
      ];
      for (const p of pessoas) {
        const id = await db.funcionario({ branchId: filial, status: p.status });
        for (const v of p.validades) await db.linhas("insert into public.employee_aso (employee_id, tipo, data_validade, ativo) values ($1, (enum_range(null::public.aso_type))[1], $2, $3)", [id, v, p.ativo ?? true]);
      }
      const naTelaDeAso = pessoas.filter((p) => p.status !== "desligado" && asoDoFuncionario((p.ativo ?? true) ? p.validades.map((v) => ({ data_validade: v, data_realizacao: null })) : []).codigo === "vencido").length;
      expect(naTelaDeAso).toBe(2);
      expect(await doPainel(db, filial)).toMatchObject({ aso: naTelaDeAso });
    }));

  it("só quem está logado chama, e cada um vê as filiais dele", () =>
    emTransacao(async (db) => {
      const [a, b] = [await db.filial(), await db.filial()];
      for (const f of [a, b]) await db.linhas("insert into public.tickets (titulo, descricao, categoria, solicitante, branch_id) values ('Chamado de teste', 'Texto', 'ti', $1, $2)", [(await db.usuario({ papel: "gerente", branchId: f })).id, f]);
      const gerente = await db.usuario({ papel: "gerente", branchId: a });
      const filiais = await db.como(gerente, (c) => c.linhas<{ branch_id: string }>("select branch_id from public.dashboard_filiais() where branch_id = any($1)", [[a, b]]));
      expect(filiais.map((l) => l.branch_id)).toEqual([a]);
      await expect(db.como(null, (c) => c.linhas("select * from public.dashboard_filiais()"))).rejects.toThrow(/permission denied/);
    }));
});
