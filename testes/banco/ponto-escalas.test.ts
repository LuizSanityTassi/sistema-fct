import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { conexao, emTransacao, type Banco, type Usuario } from "../apoio/banco";

/** Uma opção em rascunho, sem pendência, de janeiro de 2027. */
const opcao = (db: Banco, filial: string, n = 1, alertas: unknown[] = []) =>
  db.valor<string>(
    "insert into public.esc_simulacoes (lote, branch_id, opcao, ano, mes, jornada_semanal, folgas_permitidas, config, equipe, cobertura, alertas) values ($1, $2, $3, 2027, 1, 40, '{2}', '{}', '[]', '[]', $4) returning id",
    [randomUUID(), filial, n, JSON.stringify(alertas)],
  );
const versao = (db: Banco, id: string) => db.valor<string>("select atualizado_em::text from public.esc_simulacoes where id = $1", [id]);
const publicar = async (db: Banco, quem: Usuario, id: string, o: { continua?: boolean; lida?: string } = {}) => {
  const lida = o.lida ?? (await versao(db, id));
  return db.como(quem, (c) => c.valor<string | null>("select public.esc_publicar($1, $2, $3)", [id, o.continua ?? false, lida]));
};
const situacoes = (db: Banco, ids: string[]) => db.linhas<{ id: string; situacao: string }>("select id, situacao from public.esc_simulacoes where id = any($1::uuid[])", [ids]).then((l) => ids.map((id) => l.find((x) => x.id === id)?.situacao));

describe("publicar a escala oficial", () => {
  it("a nova entra e a anterior sai juntas", () =>
    emTransacao(async (db) => {
      const filial = await db.filial();
      const gerente = await db.usuario({ papel: "gerente", branchId: filial });
      const [a, b] = [await opcao(db, filial), await opcao(db, filial, 2)];
      expect(await publicar(db, gerente, a)).toBeNull();
      expect(await publicar(db, gerente, b, { continua: true })).toBe(a);
      expect(await situacoes(db, [a, b])).toEqual(["substituida", "oficial"]);
      expect(await db.linhas("select continua, publicado_por from public.esc_simulacoes where id = $1", [b])).toEqual([{ continua: true, publicado_por: gerente.id }]);
    }));

  it("se a nova não pode ser publicada, a anterior continua oficial", () =>
    emTransacao(async (db) => {
      const filial = await db.filial();
      const rh = await db.usuario({ papel: "rh" });
      const oficial = await opcao(db, filial);
      await publicar(db, rh, oficial);
      const comPendencia = await opcao(db, filial, 2, [{ severidade: "alta", mensagem: "Falta folga" }]);
      await expect(publicar(db, rh, comPendencia)).rejects.toThrow("Resolva as pendências");
      const semAnalise = await opcao(db, filial, 3);
      await db.linhas("update public.esc_simulacoes set analise_pendente = true where id = $1", [semAnalise]);
      await expect(publicar(db, rh, semAnalise)).rejects.toThrow("Atualize as pendências");
      const mudou = await opcao(db, filial, 4);
      await expect(publicar(db, rh, mudou, { lida: "2027-01-01 00:00:00+00" })).rejects.toThrow("A escala mudou enquanto era publicada");
      await expect(publicar(db, rh, oficial)).rejects.toThrow("já foi publicada");
      expect(await situacoes(db, [oficial, comPendencia, semAnalise, mudou])).toEqual(["oficial", "rascunho", "rascunho", "rascunho"]);
    }));

  it("só quem acessa a escala da filial publica", () =>
    emTransacao(async (db) => {
      const [filial, outra] = [await db.filial(), await db.filial()];
      const id = await opcao(db, filial);
      for (const quem of [await db.usuario({ papel: "gerente", branchId: outra }), await db.usuario({ papel: "usuario", branchId: filial })]) {
        await expect(publicar(db, quem, id), quem.papel).rejects.toThrow("não tem acesso a essa filial");
      }
      await expect(db.como(null, (c) => c.valor("select public.esc_publicar($1, false, now())", [id]))).rejects.toThrow("permission denied");
      expect(await situacoes(db, [id])).toEqual(["rascunho"]);
    }));

  it("duas pessoas publicando ao mesmo tempo: fica uma oficial só, sem erro", async () => {
    const [um, dois] = [await conexao(), await conexao()];
    const { db } = um;
    await db.linhas("begin");
    const filial = await db.filial();
    const empresa = await db.valor<string>("select organization_id from public.branches where id = $1", [filial]);
    const rh = await db.usuario({ papel: "rh" });
    const [a, b] = [await opcao(db, filial), await opcao(db, filial, 2)];
    await db.linhas("commit");
    try {
      await db.linhas("begin");
      await dois.db.linhas("begin");
      await publicar(db, rh, a);
      const segunda = publicar(dois.db, rh, b);
      await new Promise((f) => setTimeout(f, 300)); // a segunda fica esperando a primeira terminar
      await db.linhas("commit");
      expect(await segunda).toBe(a);
      await dois.db.linhas("commit");
      expect(await situacoes(db, [a, b])).toEqual(["substituida", "oficial"]);
    } finally {
      for (const c of [db, dois.db]) await c.linhas("rollback");
      await db.linhas("delete from public.esc_simulacoes where branch_id = $1", [filial]);
      await db.linhas("delete from auth.users where id = $1", [rh.id]);
      await db.linhas("delete from public.branches where id = $1", [filial]);
      await db.linhas("delete from public.organizations where id = $1", [empresa]);
      await um.fechar();
      await dois.fechar();
    }
  });
});
