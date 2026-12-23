import { describe, expect, it } from "vitest";
import { emTransacao } from "../apoio/banco";

const item = (o: object) => ({ integracao: "retorno:teste", nome: "Retorno de teste", area: "financeiro", estado: "falha", motivo: "parou", problema: true, normal: false, ...o });

describe("incidentes das integrações", () => {
  it("o mesmo problema não abre dois incidentes; encerra quando normaliza e abre outro se voltar", () =>
    emTransacao(async (db) => {
      const mandar = (...itens: object[]) => db.como("servico", (s) => s.linhas("select * from public.integracao_incidentes_atualizar($1::jsonb)", [JSON.stringify(itens)]));
      expect(await mandar(item({}), item({ integracao: "whatsapp", area: "ti" }))).toEqual([{ abertos: 2, normalizados: 0, em_aberto: 2 }]);
      expect(await mandar(item({ motivo: "segue parado" }))).toEqual([{ abertos: 0, normalizados: 0, em_aberto: 2 }]);
      // processando ou aguardando: nem abre nem encerra
      expect(await mandar(item({ problema: false }))).toEqual([{ abertos: 0, normalizados: 0, em_aberto: 2 }]);
      expect(await mandar(item({ problema: false, normal: true }))).toEqual([{ abertos: 0, normalizados: 1, em_aberto: 1 }]);
      expect(await mandar(item({}))).toEqual([{ abertos: 1, normalizados: 0, em_aberto: 2 }]);
      expect(await db.linhas("select motivo, verificacoes, normalizado_em is not null as fechado from public.integracao_incidentes where integracao = 'retorno:teste' order by fechado desc")).toEqual([
        { motivo: "segue parado", verificacoes: 2, fechado: true },
        { motivo: "parou", verificacoes: 1, fechado: false },
      ]);
    }));

  it("administrador e TI veem todos, o Financeiro só os dele, e ninguém grava pela API", () =>
    emTransacao(async (db) => {
      await db.como("servico", (s) => s.linhas("select public.integracao_incidentes_atualizar($1::jsonb)", [JSON.stringify([item({}), item({ integracao: "whatsapp", area: "ti" })])]));
      const vistos: Record<string, number> = {};
      for (const papel of ["admin", "ti", "financeiro", "gerente", "rh"] as const) {
        const u = await db.usuario({ papel });
        vistos[papel] = await db.como(u, (c) => c.numero("select count(*) from public.integracao_incidentes"));
        await expect(db.como(u, (c) => c.linhas("delete from public.integracao_incidentes"))).rejects.toThrow("permission denied");
        await expect(db.como(u, (c) => c.linhas("select public.integracao_incidentes_atualizar('[]')"))).rejects.toThrow("permission denied");
      }
      expect(vistos).toEqual({ admin: 2, ti: 2, financeiro: 1, gerente: 0, rh: 0 });
    }));
});

describe("sinais das integrações", () => {
  it("só administrador, TI e o servidor leem", () =>
    emTransacao(async (db) => {
      const ler = "select public.integracoes_sinais()";
      for (const papel of ["admin", "ti"] as const) expect(await db.como(await db.usuario({ papel }), (c) => c.valor(ler))).toBeTruthy();
      expect(await db.como("servico", (c) => c.valor(ler))).toBeTruthy();
      for (const papel of ["financeiro", "gerente", "rh"] as const) await expect(db.como(await db.usuario({ papel }), (c) => c.valor(ler))).rejects.toThrow("Só o administrador e a TI");
      await expect(db.como(null, (c) => c.valor(ler))).rejects.toThrow("permission denied");
    }));

  it("separa o retorno por faixa de filiais, pelo CNPJ do arquivo e dos lotes, e ignora arquivo arquivado", () =>
    emTransacao(async (db) => {
      await db.linhas("update public.conc_arquivos set arquivado_em = now() where arquivado_em is null");
      await db.linhas("insert into public.conc_config (chave, valor) values ('faixas', $1::jsonb) on conflict (chave) do update set valor = excluded.valor", [
        JSON.stringify([{ nome: "Um", min: 901, max: 909 }, { nome: "Dois", min: 911, max: 919 }, { nome: "Três", min: 921, max: 929 }]),
      ]);
      const lojas: [string, string][] = [["F901", "11.111.111/0001-11"], ["F911", "22.222.222/0001-22"]];
      for (const [codigo, cnpj] of lojas) await db.linhas("update public.branches set cnpj = $2 where id = $1", [await db.filial({ codigo }), cnpj]);
      const arquivo = (nome: string, origem: string, dias: number, meta: object, arquivado = false) =>
        db.linhas("insert into public.conc_arquivos (tipo, nome, extensao, storage_path, tamanho, sha256, origem, meta, enviado_em, arquivado_em) values ('dda_ret', $1, 'ret', $1, 1, $1, $2, $3::jsonb, now() - make_interval(days => $4), case when $5 then now() end)", [nome, origem, JSON.stringify(meta), dias, arquivado]);
      await arquivo("t1", "agente", 5, { cnpj: "11111111000111" });
      await arquivo("t2", "upload", 2, { cnpj: "33333333000133", lotes: ["22222222000122"] });
      await arquivo("t3", "agente", 1, { cnpj: "11111111000111" }, true);
      const { retornos } = await db.como("servico", (s) => s.valor<{ retornos: { nome: string; ultimo: string | null; pelo_agente: string | null; arquivos_30d: number }[] }>("select public.integracoes_sinais()"));
      expect(retornos.map((r) => [r.nome, r.ultimo ? Math.round((Date.now() - Date.parse(r.ultimo)) / 86_400_000) : null, !!r.pelo_agente, r.arquivos_30d])).toEqual([["Um", 5, true, 1], ["Dois", 2, false, 1], ["Três", null, false, 0]]);
    }));
});
