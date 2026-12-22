import { describe, expect, it } from "vitest";
import { emTransacao, type Banco, type Usuario } from "../apoio/banco";

async function preparar(db: Banco) {
  const [loja, outra] = [await db.filial(), await db.filial()];
  const ana = await db.funcionario({ branchId: loja, nome: "Ana Teste" });
  const equipamento = (branchId: string, extra: { responsavel?: string; ativo?: boolean } = {}) =>
    db.valor<string>(
      "insert into public.it_assets (branch_id, tipo, descricao, patrimonio, ip, hostname, anydesk, observacoes, responsavel_employee_id, ativo) values ($1, 'computador', 'Desktop de teste', $2, '10.0.0.9', 'pc-teste', '000 000 000', 'Anotação da TI', $3, $4) returning id",
      [branchId, `T-${crypto.randomUUID().slice(0, 8)}`, extra.responsavel ?? null, extra.ativo ?? true],
    );
  const quem = {
    admin: await db.usuario({ papel: "admin" }),
    ti: await db.usuario({ papel: "ti" }),
    tiAdmin: await db.usuario({ papel: "marketing", adminSistema: true }),
    rh: await db.usuario({ papel: "rh" }),
    financeiro: await db.usuario({ papel: "financeiro" }),
    gerente: await db.usuario({ papel: "gerente", branchId: loja }),
    colaborador: await db.usuario({ papel: "usuario", branchId: loja }),
    gerenteOutra: await db.usuario({ papel: "gerente", branchId: outra }),
    manutencao: await db.usuario({ papel: "manutencao" }),
    relogio: await db.usuario({ papel: "relogio", branchId: loja }),
    desativado: await db.usuario({ papel: "gerente", branchId: loja, ativo: false }),
  };
  const abrir = (u: Usuario, ativo: string | null, filial = loja, categoria = "ti") =>
    db.como(u, (c) => c.valor<string>("insert into public.tickets (titulo, categoria, solicitante, branch_id, asset_id) values ('Tela piscando', $1::public.ticket_category, $2, $3, $4) returning id", [categoria, u.id, filial, ativo]));
  const situacao = (u: Usuario, chamado: string, para: string) => db.como(u, (c) => c.atingiu("update public.tickets set status = $2::public.ticket_status where id = $1", [chamado, para]));
  const historico = (ativo: string) => db.linhas<{ tipo: string; descricao: string; autor_nome: string | null }>("select tipo, descricao, autor_nome from public.it_asset_eventos where asset_id = $1 and tipo <> 'cadastro' order by created_at", [ativo]);
  return { loja, outra, ana, equipamento, quem, abrir, situacao, historico };
}

describe("quem lê o inventário", () => {
  it("a ficha completa (IP, nome na rede, AnyDesk, observações e histórico) é só de administrador e TI", () =>
    emTransacao(async (db) => {
      const { loja, equipamento, quem } = await preparar(db);
      const id = await equipamento(loja);
      const visto: Record<string, string> = {};
      for (const [nome, u] of Object.entries(quem))
        visto[nome] = await db.como(u, async (c) => [await c.numero("select count(*) from public.it_assets where id = $1", [id]), await c.numero("select count(*) from public.it_asset_eventos where asset_id = $1", [id])].join("+"));
      expect(visto).toEqual({
        admin: "1+1", ti: "1+1", tiAdmin: "1+1",
        rh: "0+0", financeiro: "0+0", gerente: "0+0", colaborador: "0+0", gerenteOutra: "0+0", manutencao: "0+0", relogio: "0+0", desativado: "0+0",
      });
    }));

  it("o resumo mostra a cada um os equipamentos das lojas dele, sem os dados de rede", () =>
    emTransacao(async (db) => {
      const { loja, outra, ana, equipamento, quem } = await preparar(db);
      const [comAna, solto, daOutra] = [await equipamento(loja, { responsavel: ana }), await equipamento(loja), await equipamento(outra)];
      await equipamento(loja, { ativo: false });
      const ids = (u: Usuario, filtro: string, valor: string) => db.como(u, async (c) => (await c.linhas<{ id: string }>(`select id from public.equipamentos_resumo(${filtro} => $1)`, [valor])).map((l) => l.id).sort());
      for (const u of [quem.admin, quem.ti, quem.rh, quem.financeiro, quem.gerente, quem.colaborador]) expect(await ids(u, "p_filial", loja), u.papel).toEqual([comAna, solto].sort());
      for (const u of [quem.gerenteOutra, quem.manutencao, quem.relogio, quem.desativado]) expect(await ids(u, "p_filial", loja), u.papel).toEqual([]);
      expect(await ids(quem.gerente, "p_id", daOutra)).toEqual([]);
      expect(await ids(quem.gerente, "p_id", solto)).toEqual([solto]);
      expect(await ids(quem.rh, "p_funcionario", ana)).toEqual([comAna]);
      const [linha] = await db.como(quem.gerente, (c) => c.linhas("select * from public.equipamentos_resumo(p_id => $1)", [comAna]));
      expect(Object.keys(linha).sort()).toEqual(["branch_id", "descricao", "garantia_ate", "id", "numero_serie", "patrimonio", "responsavel_employee_id", "status", "tipo", "unidade_codigo", "unidade_nome"]);
      await expect(db.como(null, (c) => c.linhas("select * from public.equipamentos_resumo()"))).rejects.toMatchObject({ code: "42501" });
    }));
});

describe("chamado de um equipamento", () => {
  it("ao resolver, o histórico do equipamento ganha o registro com o número e quem resolveu", () =>
    emTransacao(async (db) => {
      const { loja, equipamento, quem, abrir, situacao, historico } = await preparar(db);
      const ativo = await equipamento(loja);
      const [resolvido, cancelado, semEquipamento] = [await abrir(quem.gerente, ativo), await abrir(quem.gerente, ativo), await abrir(quem.gerente, null)];
      const numero = await db.valor<string>("select numero from public.tickets where id = $1", [resolvido]);
      await situacao(quem.ti, resolvido, "em_atendimento");
      expect(await historico(ativo)).toEqual([]);
      await situacao(quem.ti, resolvido, "resolvido");
      await situacao(quem.ti, cancelado, "cancelado");
      await situacao(quem.ti, semEquipamento, "em_atendimento");
      await situacao(quem.ti, semEquipamento, "resolvido");
      expect(await historico(ativo)).toEqual([{ tipo: "manutencao", descricao: `Chamado #${numero} resolvido: Tela piscando`, autor_nome: "Teste ti" }]);
      // gravar de novo a mesma situação não repete; reabrir e resolver outra vez é outro conserto
      await situacao(quem.ti, resolvido, "resolvido");
      expect(await historico(ativo)).toHaveLength(1);
      await situacao(quem.gerente, resolvido, "aberto");
      await situacao(quem.ti, resolvido, "em_atendimento");
      await situacao(quem.ti, resolvido, "resolvido");
      expect(await historico(ativo)).toHaveLength(2);
    }));

  it("o equipamento tem de ser da unidade do chamado, e chamado do RH não leva equipamento", () =>
    emTransacao(async (db) => {
      const { loja, outra, equipamento, quem, abrir, situacao } = await preparar(db);
      const [ativo, daOutra] = [await equipamento(loja), await equipamento(outra)];
      await expect(abrir(quem.gerente, daOutra)).rejects.toMatchObject({ code: "23514" });
      await expect(abrir(quem.gerente, ativo, loja, "rh")).rejects.toMatchObject({ code: "23514" });
      const chamado = await abrir(quem.gerente, ativo);
      const trocar = "update public.tickets set asset_id = $2 where id = $1";
      await expect(db.como("servico", (c) => c.atingiu(trocar, [chamado, daOutra]))).rejects.toMatchObject({ code: "23514" });
      // pela API ninguém troca o equipamento de um chamado aberto
      await expect(db.como(quem.ti, (c) => c.atingiu(trocar, [chamado, ativo]))).rejects.toMatchObject({ code: "42501" });
      // o equipamento muda de loja ou sai do cadastro: o chamado antigo continua valendo
      await db.linhas("update public.it_assets set branch_id = $2 where id = $1", [ativo, outra]);
      await situacao(quem.ti, chamado, "em_atendimento");
      expect(await db.valor("select status from public.tickets where id = $1", [chamado])).toBe("em_atendimento");
      await db.linhas("delete from public.it_assets where id = $1", [ativo]);
      expect(await db.linhas("select asset_id from public.tickets where id = $1", [chamado])).toEqual([{ asset_id: null }]);
    }));

  it("quem vê o chamado vê qual é o equipamento, mesmo sem ver a loja; os outros, não", () =>
    emTransacao(async (db) => {
      const { loja, equipamento, quem, abrir } = await preparar(db);
      const ativo = await equipamento(loja);
      const chamado = await abrir(quem.gerente, ativo, loja, "manutencao");
      const ve = (u: Usuario) => db.como(u, async (c) => (await c.linhas<{ id: string }>("select id from public.chamado_equipamento($1)", [chamado])).map((l) => l.id));
      for (const u of [quem.admin, quem.ti, quem.manutencao, quem.gerente, quem.colaborador]) expect(await ve(u), u.papel).toEqual([ativo]);
      for (const u of [quem.gerenteOutra, quem.relogio, quem.desativado]) expect(await ve(u), u.papel).toEqual([]);
      await db.linhas("update public.profiles set ativo = false where id = $1", [quem.gerente.id]);
      expect(await ve(quem.gerente)).toEqual([]);
    }));
});
