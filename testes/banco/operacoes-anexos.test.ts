import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emTransacao, type Banco, type Usuario } from "../apoio/banco";

const TIPOS = {
  sangria: { pasta: "sangrias", tabela: "sangria_anexos", dono: "sangria_id", papel: "usuario" },
  comprovante: { pasta: "comprovantes", tabela: "venda_comprovante_anexos", dono: "comprovante_id", papel: "usuario" },
  quebra: { pasta: "caixa", tabela: "caixa_anexos", dono: "diferenca_id", papel: "gerente" },
} as const;
type Tipo = keyof typeof TIPOS;
const LIGAR = "insert into public.sistema_config (chave, valor) values ('recurso_anexo_so_quem_enviou', '{\"ligado\": true}')";

/** Duas pessoas da mesma loja que podem anexar no mesmo registro, e quem é de fora dela. */
async function preparar(db: Banco, tipo: Tipo) {
  const { pasta, tabela, dono, papel } = TIPOS[tipo];
  const loja = await db.filial();
  const quem = {
    autor: await db.usuario({ papel, branchId: loja }),
    colega: await db.usuario({ papel, branchId: loja }),
    financeiro: await db.usuario({ papel: "financeiro" }),
    admin: await db.usuario({ papel: "admin" }),
    rh: await db.usuario({ papel: "rh" }),
  };
  const criar: Record<Tipo, () => Promise<string>> = {
    sangria: async () => {
      const conta = await db.valor<string>("insert into public.fin_contas_bancarias (apelido, aceita_sangria) values ('Banco ' || gen_random_uuid(), true) returning id");
      return db.como(quem.autor, (c) => c.valor("insert into public.caixa_sangrias (branch_id, conta_id, conta_apelido, data_retirada, data_deposito, valor) values ($1, $2, '', '2026-11-10', '2026-11-10', 100) returning id", [loja, conta]));
    },
    comprovante: () => db.como(quem.autor, (c) => c.valor("insert into public.venda_comprovantes (branch_id, tipo, empresa, cliente, valor, parcelas, data_compra) values ($1, 'convenio', 'Empresa', 'Cliente', 100, 1, '2026-11-10') returning id", [loja])),
    quebra: () => db.valor("insert into public.caixa_diferencas (branch_id, dia, nome_operador, informado, diferenca) values ($1, '2026-11-10', 'Operador', 100, -50) returning id", [loja]),
  };
  const id = await criar[tipo]();
  const subir = async (u: Usuario) => {
    const caminho = await db.valor<string>("select $1 || '/' || $2 || '/' || gen_random_uuid() || '-cupom.pdf'", [pasta, id]);
    await db.como(u, (c) => c.linhas("insert into storage.objects (bucket_id, name, version, owner_id) values ('documentos', $1, 'v', $2)", [caminho, u.id]));
    return caminho;
  };
  const anexar = async (u: Usuario) => {
    const caminho = await subir(u);
    await db.como(u, (c) => c.linhas(`insert into public.${tabela} (${dono}, nome, storage_path, mime, tamanho, enviado_por) values ($1, 'cupom.pdf', $2, 'application/pdf', 10, $3)`, [id, caminho, u.id]));
    return caminho;
  };
  const apagarArquivo = (u: Usuario, caminho: string) => db.como(u, (c) => c.atingiu("delete from storage.objects where bucket_id = 'documentos' and name = $1", [caminho]));
  const apagarRegistro = (u: Usuario, caminho: string) => db.como(u, (c) => c.atingiu(`delete from public.${tabela} where storage_path = $1`, [caminho]));
  return { loja, quem, tabela, subir, anexar, apagarArquivo, apagarRegistro };
}

describe("apagar o anexo que a loja enviou", () => {
  it.each<Tipo>(["sangria", "comprovante", "quebra"])("%s: o arquivo registrado não some sozinho, nem com o administrador; primeiro sai o registro", (tipo) =>
    emTransacao(async (db) => {
      const { quem, anexar, apagarArquivo, apagarRegistro } = await preparar(db, tipo);
      const caminho = await anexar(quem.autor);
      for (const [nome, u] of Object.entries(quem)) expect(await apagarArquivo(u, caminho), nome).toBe(0);
      expect(await apagarRegistro(quem.autor, caminho)).toBe(1);
      expect(await apagarArquivo(quem.autor, caminho)).toBe(1);
    }),
  );

  it.each<Tipo>(["sangria", "comprovante", "quebra"])("%s: arquivo que ainda não foi registrado sai: é a limpeza do próprio envio que falhou", (tipo) =>
    emTransacao(async (db) => {
      const { quem, subir, apagarArquivo } = await preparar(db, tipo);
      expect(await apagarArquivo(quem.autor, await subir(quem.autor))).toBe(1);
    }),
  );

  it.each<Tipo>(["sangria", "comprovante"])("%s: fica na auditoria quem apagou e o que era", (tipo) =>
    emTransacao(async (db) => {
      const { quem, tabela, anexar, apagarRegistro } = await preparar(db, tipo);
      const caminho = await anexar(quem.autor);
      const id = await db.valor(`select id from public.${tabela} where storage_path = $1`, [caminho]);
      // enquanto a empresa não decide, a loja continua podendo tirar o anexo de um colega
      expect(await apagarRegistro(quem.colega, caminho)).toBe(1);
      expect(await db.linhas("select user_id, acao, registro_id, valor_anterior ->> 'nome' as nome, valor_anterior ->> 'enviado_por' as enviado_por from public.audit_logs where entidade = $1", [tabela])).toEqual([
        { user_id: quem.colega.id, acao: "excluir", registro_id: id, nome: "cupom.pdf", enviado_por: quem.autor.id },
      ]);
    }),
  );

  it.each<Tipo>(["sangria", "comprovante"])("%s: com o recurso ligado, só quem enviou, o financeiro e o administrador apagam", (tipo) =>
    emTransacao(async (db) => {
      const { quem, anexar, apagarRegistro } = await preparar(db, tipo);
      await db.linhas(LIGAR);
      expect(await apagarRegistro(quem.colega, await anexar(quem.autor))).toBe(0);
      for (const u of [quem.autor, quem.financeiro, quem.admin]) expect(await apagarRegistro(u, await anexar(quem.autor)), u.papel).toBe(1);
    }),
  );

  it.each<Tipo>(["sangria", "comprovante"])("%s: em teste, a regra só vale na filial escolhida", (tipo) =>
    emTransacao(async (db) => {
      const [dentro, fora] = [await preparar(db, tipo), await preparar(db, tipo)];
      await db.linhas("insert into public.sistema_config (chave, valor) values ('recurso_anexo_so_quem_enviou', jsonb_build_object('ligado', false, 'filiais', jsonb_build_array($1::text)))", [dentro.loja]);
      expect(await dentro.apagarRegistro(dentro.quem.colega, await dentro.anexar(dentro.quem.autor))).toBe(0);
      expect(await dentro.apagarRegistro(dentro.quem.autor, await dentro.anexar(dentro.quem.autor))).toBe(1);
      expect(await fora.apagarRegistro(fora.quem.colega, await fora.anexar(fora.quem.autor))).toBe(1);
    }),
  );

  it("quebra: o registro continua saindo só com quem enviou e o financeiro", () =>
    emTransacao(async (db) => {
      const { quem, anexar, apagarRegistro } = await preparar(db, "quebra");
      expect(await apagarRegistro(quem.colega, await anexar(quem.autor))).toBe(0);
      for (const u of [quem.autor, quem.financeiro, quem.admin]) expect(await apagarRegistro(u, await anexar(quem.autor)), u.papel).toBe(1);
    }));

  it("a migração pode rodar de novo e não mexe nos arquivos de outras áreas", () =>
    emTransacao(async (db) => {
      await db.linhas(readFileSync("supabase/migrations/0271_anexos_apagar_com_registro.sql", "utf8"));
      const { quem, anexar, apagarArquivo } = await preparar(db, "sangria");
      expect(await apagarArquivo(quem.colega, await anexar(quem.autor))).toBe(0);
      await db.linhas("insert into storage.objects (bucket_id, name, version) values ('documentos', 'folha/2026-11/teste.pdf', 'v')");
      expect(await apagarArquivo(quem.rh, "folha/2026-11/teste.pdf")).toBe(1);
    }));
});
