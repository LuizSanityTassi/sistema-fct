import { describe, expect, it } from "vitest";
import { type Banco, emTransacao } from "../apoio/banco";
import { BOLETOS_ANTIGA, LISTA_ANTIGA, semear } from "../apoio/fornecedores-antigos";

const COLUNAS = "chave, conciliacao_id, criado_em, raiz, cnpj_num, banco, beneficiario, fornecedor, fornecedor_real, valor, vencimento, grupo, fora_padrao";
/** Quantas linhas estão só de um lado: a tabela guardada contra o cálculo a partir de todos os itens. */
const diferentes = (db: Banco) =>
  db.numero(`select count(*) from (
    (select ${COLUNAS} from public.conc_boletos_atuais except select ${COLUNAS} from public.conc_boletos_vistos)
    union all (select ${COLUNAS} from public.conc_boletos_vistos except select ${COLUNAS} from public.conc_boletos_atuais)) d`);
const quantos = (db: Banco) => db.numero("select count(*) from public.conc_boletos_atuais");

describe("situação atual de cada boleto (0231)", () => {
  it("continua igual ao cálculo antigo depois de cada tipo de mudança", () =>
    emTransacao(async (db) => {
      expect(await quantos(db)).toBe(0);
      await db.linhas(semear(600, 8));
      expect(await quantos(db)).toBeGreaterThan(400);
      expect(await diferentes(db)).toBe(0);

      const passos: [string, string][] = [
        ["de-para aplicado em alguns itens", "update public.conc_itens set fornecedor_real = 'NOME CERTO' where random() < 0.1"],
        ["valor, vencimento e grupo mudam", "update public.conc_itens set valor = valor + 1, vencimento = vencimento + 1, grupo = 'exato' where random() < 0.1"],
        ["boleto perde o código de barras", "update public.conc_itens set barra = null where random() < 0.1"],
        ["boleto ganha o código de barras", "update public.conc_itens set barra = '341' || repeat('8', 41) where barra is null and random() < 0.5"],
        ["CNPJ corrigido", "update public.conc_itens set cnpj = '99.999.999/0001-99' where random() < 0.05"],
        ["chave trocada", "update public.conc_itens set chave = chave || 'x' where random() < 0.02"],
        ["anomalia marcada", `update public.conc_itens set dados = dados || '{"fora_padrao": true}' where random() < 0.05`],
        ["itens apagados", "delete from public.conc_itens where random() < 0.05"],
        ["a conciliação mais nova é excluída", "delete from public.conc_conciliacoes where criado_em = (select max(criado_em) from public.conc_conciliacoes)"],
        ["uma do meio é excluída", "delete from public.conc_conciliacoes where id = (select id from public.conc_conciliacoes order by criado_em offset 3 limit 1)"],
      ];
      for (const [nome, sql] of passos) {
        await db.linhas(sql);
        expect(await diferentes(db), nome).toBe(0);
      }

      // conciliação gravada com data antiga não passa por cima da mais nova
      await db.linhas(`with c as (insert into public.conc_conciliacoes (criado_em, fil_min, fil_max) values ('2026-12-01', 1, 10) returning id)
        insert into public.conc_itens (conciliacao_id, chave, grupo, categoria, cnpj, barra, valor)
        select c.id, a.chave, 'so_dda', 'VELHO', '10.000.001/0001-01', '001' || repeat('1', 41), 1 from c, (select chave from public.conc_boletos_atuais limit 50) a`);
      expect(await diferentes(db), "conciliação antiga gravada depois").toBe(0);
      expect(await db.numero("select count(*) from public.conc_boletos_atuais where valor = 1 and banco = '001'")).toBe(0);

      const antes = await quantos(db);
      await db.linhas("select private.conc_boletos_atuais_refazer(null)");
      expect(await quantos(db)).toBe(antes);
      expect(await diferentes(db), "refeita do zero").toBe(0);
      await db.linhas("truncate public.conc_itens");
      expect(await quantos(db)).toBe(0);
    }));

  it("marcar como enviado ao Omie não mexe na situação guardada", () =>
    emTransacao(async (db) => {
      await db.linhas(semear(50, 3));
      const linhas = () => db.linhas("select chave, ctid::text from public.conc_boletos_atuais order by chave");
      const antes = await linhas();
      await db.linhas("update public.conc_itens set enviado_em = now()");
      expect(await linhas()).toEqual(antes);
    }));

  it("lista, ficha e boletos do fornecedor dão o mesmo resultado de antes", () =>
    emTransacao(async (db) => {
      await db.linhas(LISTA_ANTIGA);
      await db.linhas(BOLETOS_ANTIGA);
      await db.linhas(semear(900, 6, 60));
      await db.linhas("update public.conc_itens set fornecedor_real = 'DISTRIBUIDORA REAL' where random() < 0.2");
      const NUMEROS = "raiz, qtd, total, cnpjs, bancos, exatos, divergencias, fora_padrao, primeiro, ultimo, ultimo_venc";
      for (const q of [null, "", "  ", "FORNECEDOR 7", "fornecedor 1", "ltda", "distribuidora", "10.000.012", "10000012/0001", "0001", "não existe", "%", "_"]) {
        const [antiga, nova] = await Promise.all(["antiga_fornecedores_lista", "conc_fornecedores_lista"].map((f) => db.linhas(`select ${NUMEROS} from public.${f}($1, 1000) order by raiz`, [q])));
        expect(nova, `busca ${JSON.stringify(q)}`).toEqual(antiga);
        if (q !== "não existe") expect(nova.length, `busca ${JSON.stringify(q)}`).toBeGreaterThan(0);
      }
      // o nome mostrado é de um boleto da conciliação mais nova daquele fornecedor
      expect(
        await db.numero(`select count(*) from public.conc_fornecedores_lista(null, 1000) l
          where not exists (select 1 from public.conc_boletos_vistos b where b.raiz = l.raiz and b.criado_em = l.ultimo and b.beneficiario = l.nome)`),
      ).toBe(0);
      expect(await db.linhas("select raiz from public.conc_fornecedores_lista(null, 7)")).toHaveLength(7);

      const raizes = (await db.linhas<{ raiz: string }>("select distinct raiz from public.conc_boletos_atuais")).map((r) => r.raiz);
      expect(raizes.length).toBeGreaterThan(50);
      const [ba, bn] = await Promise.all(["antiga_boletos_da_raiz", "conc_boletos_da_raiz"].map((f) => db.linhas(`select * from public.${f}($1) order by chave`, [raizes])));
      expect(bn.length).toBeGreaterThan(700);
      expect(bn).toEqual(ba);
    }));

  it("quem lia continua lendo, quem não lia continua sem ler, e ninguém grava", () =>
    emTransacao(async (db) => {
      await db.linhas(semear(60, 3));
      const total = await quantos(db);
      const ler = (d: Banco) => d.numero("select count(*) from public.conc_boletos_atuais");
      const listar = (d: Banco) => d.linhas("select raiz from public.conc_fornecedores_lista(null, 1000)");
      for (const papel of ["admin", "diretor_geral", "coordenadora_financeira", "financeiro", "contador"] as const) {
        const quem = await db.usuario({ papel });
        expect(await db.como(quem, ler), papel).toBe(total);
        expect((await db.como(quem, listar)).length, papel).toBeGreaterThan(30);
        await expect(db.como(quem, (d) => d.linhas("update public.conc_boletos_atuais set valor = 0")), papel).rejects.toThrow(/permission denied/);
        await expect(db.como(quem, (d) => d.linhas("delete from public.conc_boletos_atuais")), papel).rejects.toThrow(/permission denied/);
      }
      for (const papel of ["gerente", "coordenador", "rh", "compras", "usuario", "relogio"] as const) {
        const quem = await db.usuario({ papel });
        expect(await db.como(quem, ler), papel).toBe(0);
        expect(await db.como(quem, listar), papel).toEqual([]);
      }
      const desligado = await db.usuario({ papel: "financeiro", ativo: false });
      expect(await db.como(desligado, ler)).toBe(0);
      await expect(db.como(null, ler)).rejects.toThrow(/permission denied/);
      await expect(db.como(null, listar)).rejects.toThrow(/permission denied/);

      // o financeiro exclui uma conciliação pela tela: a situação guardada acompanha
      const financeiro = await db.usuario({ papel: "financeiro" });
      expect(await db.como(financeiro, (d) => d.atingiu("delete from public.conc_conciliacoes where criado_em = (select max(criado_em) from public.conc_conciliacoes)"))).toBe(1);
      expect(await diferentes(db)).toBe(0);
    }));
});
