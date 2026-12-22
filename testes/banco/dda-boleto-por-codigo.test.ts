// O boleto é um só, qualquer que seja a filial na chave (0351): pendências pelo código e "já enviada" pelo código de barras.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { normalizarBarra } from "@/lib/conciliacao/duplicidade";
import { type Banco, emTransacao, type Papel } from "../apoio/banco";

const barra = (n: number) => "341" + String(n).padStart(41, "0");
let relogio = 0;
const conciliacao = (db: Banco) => db.valor<string>("insert into public.conc_conciliacoes (criado_em, fil_min, fil_max) values (timestamptz '2026-12-22 09:00-03' + make_interval(mins => $1), 301, 504) returning id", [++relogio]);
type Item = { chave: string; barra?: string | null; cnpj?: string; fornecedor?: string };
async function itens(db: Banco, conc: string, lista: Item[]) {
  for (const i of lista)
    await db.linhas("insert into public.conc_itens (conciliacao_id, chave, grupo, categoria, barra, cnpj, fornecedor, valor, vencimento) values ($1, $2, 'so_dda', 'SO_DDA', $3, $4, $5, 100, '2026-12-28')", [
      conc, i.chave, i.barra ?? null, i.cnpj ?? "10.000.001/0001-01", i.fornecedor ?? null,
    ]);
}
const enviar = (db: Banco, chave: string, b: string | null, beneficiario = "FORNECEDOR UM") =>
  db.linhas("insert into public.conc_enviados_omie (chave, barra, via, valor, beneficiario) values ($1, $2, 'planilha', 100, $3) on conflict (chave) do update set enviado_em = now(), desfeito_em = null", [chave, b, beneficiario]);
const desfazer = (db: Banco, chave: string) => db.atingiu("update public.conc_enviados_omie set desfeito_em = now() where chave = $1", [chave]);
const enviada = (db: Banco, conc: string, chave: string) => db.valor<boolean>("select enviado_em is not null from public.conc_itens where conciliacao_id = $1 and chave = $2", [conc, chave]);

describe("conta já enviada à Omie", () => {
  it("boleto enviado com uma filial nasce como enviado quando volta com outra, e desfazer desmarca os dois", () =>
    emTransacao(async (db) => {
      const [c1, c2] = [await conciliacao(db), await conciliacao(db)];
      await itens(db, c1, [{ chave: "DDAUM|301", barra: barra(1) }]);
      await enviar(db, "DDAUM|301", barra(1));
      expect(await enviada(db, c1, "DDAUM|301")).toBe(true);

      await itens(db, c2, [{ chave: "DDAUM|421", barra: barra(1) }, { chave: "DDADOIS|421", barra: barra(2) }]);
      expect(await enviada(db, c2, "DDAUM|421"), "mesmo boleto, filial do título que apareceu").toBe(true);
      expect(await enviada(db, c2, "DDADOIS|421"), "outro boleto").toBe(false);

      expect(await desfazer(db, "DDAUM|301")).toBe(1);
      expect(await enviada(db, c1, "DDAUM|301")).toBe(false);
      expect(await enviada(db, c2, "DDAUM|421"), "desfeito: volta para a lista nas duas").toBe(false);

      // enviado de novo, agora com a filial nova: marca também a conciliação antiga
      await enviar(db, "DDAUM|421", barra(1));
      expect([await enviada(db, c1, "DDAUM|301"), await enviada(db, c2, "DDAUM|421")]).toEqual([true, true]);
      await db.linhas("delete from public.conc_enviados_omie where chave = 'DDAUM|421'");
      expect([await enviada(db, c1, "DDAUM|301"), await enviada(db, c2, "DDAUM|421")]).toEqual([false, false]);
    }));

  it("boleto de pessoa física também: ele não fica em conc_boletos_atuais", () =>
    emTransacao(async (db) => {
      const [c1, c2] = [await conciliacao(db), await conciliacao(db)];
      const cpf = "111.111.111-11";
      await itens(db, c1, [{ chave: "DDAPF|301", barra: barra(3), cnpj: cpf }]);
      await enviar(db, "DDAPF|301", barra(3));
      await itens(db, c2, [{ chave: "DDAPF|302", barra: barra(3), cnpj: cpf }]);
      expect(await db.numero("select count(*) from public.conc_boletos_atuais")).toBe(0);
      expect(await enviada(db, c2, "DDAPF|302")).toBe(true);
      await desfazer(db, "DDAPF|301");
      expect(await enviada(db, c2, "DDAPF|302"), "sem isto a conta a pagar ficaria escondida").toBe(false);
    }));

  it("a linha digitável e o código de barras são o mesmo boleto, com a mesma conta do sistema", () =>
    emTransacao(async (db) => {
      const digitos = Array.from({ length: 48 }, (_, i) => String((i * 7) % 10)).join("");
      for (const v of [digitos.slice(0, 44), digitos.slice(0, 47), digitos, "341.12 3", "", null, "abc"])
        expect(await db.valor("select private.barra44($1)", [v]), String(v)).toBe(normalizarBarra(v) || null);
      const linha = digitos.slice(0, 47);
      const [c1, c2] = [await conciliacao(db), await conciliacao(db)];
      await itens(db, c1, [{ chave: "DDALD|301", barra: linha }]);
      await enviar(db, "DDALD|301", normalizarBarra(linha));
      await itens(db, c2, [{ chave: "DDALD|305", barra: normalizarBarra(linha) }]);
      expect(await enviada(db, c2, "DDALD|305")).toBe(true);
    }));

  it("título enviado antes de a chave ter o fornecedor: só o do mesmo fornecedor nasce como enviado", () =>
    emTransacao(async (db) => {
      const longo = "FORNECEDOR DE NOME MUITO COMPRIDO ".repeat(4).trim();
      await enviar(db, "TR301-123/01-0|301", null, "FORNECEDOR UM");
      await enviar(db, "TR301-124/01-0|301", null, longo.slice(0, 80));
      const c = await conciliacao(db);
      await itens(db, c, [
        { chave: "TR301-123/01-0~AAAAAA|301", fornecedor: "FORNECEDOR UM" },
        { chave: "TR301-123/01-0~BBBBBB|301", fornecedor: "FORNECEDOR DOIS" },
        { chave: "TR301-124/01-0~CCCCCC|301", fornecedor: longo },
      ]);
      expect(await enviada(db, c, "TR301-123/01-0~AAAAAA|301")).toBe(true);
      expect(await enviada(db, c, "TR301-123/01-0~BBBBBB|301")).toBe(false);
      expect(await enviada(db, c, "TR301-124/01-0~CCCCCC|301")).toBe(true);
      await desfazer(db, "TR301-123/01-0|301");
      expect(await enviada(db, c, "TR301-123/01-0~AAAAAA|301")).toBe(false);
    }));

  it("a migração marca o que já estava no banco com outra filial, e pode rodar de novo", () =>
    emTransacao(async (db) => {
      const c = await conciliacao(db);
      await itens(db, c, [{ chave: "DDAA|301", barra: barra(5) }, { chave: "DDAA|302", barra: barra(5) }, { chave: "DDAB|301", barra: barra(6) }, { chave: "DDAC|301", barra: barra(7) }]);
      await enviar(db, "DDAA|301", barra(5));
      await enviar(db, "DDAC|301", barra(7));
      await desfazer(db, "DDAC|301");
      // como estava antes da migração: só a chave igual ficava marcada
      await db.linhas("update public.conc_itens set enviado_em = null where chave = 'DDAA|302'");
      const sql = readFileSync(fileURLToPath(new URL("../../supabase/migrations/0351_conc_boleto_por_codigo.sql", import.meta.url)), "utf8");
      for (const vez of [1, 2]) {
        await db.linhas(sql);
        const marcadas = await db.linhas("select chave from public.conc_itens where enviado_em is not null order by chave");
        expect(marcadas.map((m) => m.chave), `${vez}ª vez`).toEqual(["DDAA|301", "DDAA|302"]);
      }
    }));
});

describe("pendências pelo código do boleto", () => {
  it("traz todas as filiais do boleto, só para quem já podia ler", () =>
    emTransacao(async (db) => {
      await db.linhas(`insert into public.conc_pendencias (chave, problema, valor) values ('DDAUM|301', 'SO_DDA', 1), ('DDAUM|421', 'VALOR', 1), ('DDAUM|', 'SO_DDA', 1), ('DDAUMA|301', 'SO_DDA', 1), ('TR301-1/01-0|301', 'SO_TRIER', 1)`);
      const ler = (d: Banco) => d.linhas<{ chave: string }>("select chave from public.conc_pendencias_dos_codigos($1) order by chave", [["DDAUM", "NAOTEM"]]).then((l) => l.map((x) => x.chave));
      for (const papel of ["admin", "financeiro", "contador"] as Papel[]) expect(await db.como(await db.usuario({ papel }), ler), papel).toEqual(["DDAUM|", "DDAUM|301", "DDAUM|421"]);
      expect(await db.como("servico", ler)).toHaveLength(3);
      for (const papel of ["gerente", "rh", "compras", "usuario"] as Papel[]) expect(await db.como(await db.usuario({ papel }), ler), papel).toEqual([]);
      expect(await db.como(await db.usuario({ papel: "financeiro", ativo: false }), ler)).toEqual([]);
      await expect(db.como(null, ler)).rejects.toThrow(/permission denied/);
    }));
});
