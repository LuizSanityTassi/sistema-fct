import { describe, expect, it } from "vitest";
import { emTransacao } from "../apoio/banco";

describe("registro das rodadas dos robôs", () => {
  it("só o servidor grava; administrador e TI leem", () =>
    emTransacao(async (db) => {
      await db.como("servico", (s) => s.linhas("select public.robo_execucao_abrir('conciliacao')"));
      const vistos: Record<string, number> = {};
      for (const papel of ["admin", "ti", "financeiro", "gerente"] as const) {
        const u = await db.usuario({ papel });
        vistos[papel] = await db.como(u, (c) => c.numero("select count(*) from public.robo_execucoes"));
        await expect(db.como(u, (c) => c.linhas("select public.robo_execucao_abrir('conciliacao')"))).rejects.toThrow("permission denied");
        await expect(db.como(u, (c) => c.linhas("insert into public.robo_execucoes (rotina) values ('conciliacao')"))).rejects.toThrow("permission denied");
      }
      expect(vistos).toEqual({ admin: 1, ti: 1, financeiro: 0, gerente: 0 });
      await expect(db.como(null, (c) => c.linhas("select * from public.robo_saude()"))).rejects.toThrow("permission denied");
    }));

  it("rodada que morreu no meio vira erro na seguinte, e a saúde conta as falhas desde o último sucesso", () =>
    emTransacao(async (db) => {
      const admin = await db.usuario({ papel: "admin" });
      await db.linhas(`insert into public.robo_execucoes (rotina, iniciada_em, terminada_em, situacao, resumo) values
        ('vendas-hoje', now() - interval '61 days', now() - interval '61 days', 'ok', 'velha'),
        ('vendas-hoje', now() - interval '3 hours', now() - interval '3 hours', 'ok', '42 lojas'),
        ('vendas-hoje', now() - interval '2 hours', now() - interval '2 hours', 'erro', 'Trier fora do ar'),
        ('vendas-hoje', now() - interval '1 hour', null, 'rodando', null),
        ('omie-exatos', now() - interval '1 minute', null, 'rodando', null)`);
      const saude = () => db.como(admin, (c) => c.linhas("select rotina, ultima_situacao, ultimo_resumo, falhas_seguidas, rodadas_7d, falhas_7d from public.robo_saude() order by rotina"));
      expect(await saude()).toEqual([
        { rotina: "omie-exatos", ultima_situacao: "rodando", ultimo_resumo: null, falhas_seguidas: 0, rodadas_7d: 1, falhas_7d: 0 },
        { rotina: "vendas-hoje", ultima_situacao: "erro", ultimo_resumo: null, falhas_seguidas: 2, rodadas_7d: 3, falhas_7d: 2 },
      ]);
      await db.como("servico", (s) => s.linhas("select public.robo_execucao_abrir('vendas-hoje')"));
      expect(await db.linhas("select situacao, left(resumo, 12) as resumo from public.robo_execucoes where rotina = 'vendas-hoje' order by iniciada_em")).toEqual([
        { situacao: "ok", resumo: "42 lojas" },
        { situacao: "erro", resumo: "Trier fora d" },
        { situacao: "erro", resumo: "Interrompida" },
        { situacao: "rodando", resumo: null },
      ]);
    }));
});

describe("área de chegada dos arquivos (bucket entrada)", () => {
  it("ninguém lê, grava ou apaga pela API, nem o administrador; só o servidor", () =>
    emTransacao(async (db) => {
      const caminho = "pessoa/00000000-0000-4000-8000-000000000001/00000000-0000-4000-9000-000000000001";
      await db.como("servico", (s) => s.linhas("insert into storage.objects (bucket_id, name, version) values ('entrada', $1, 'v')", [caminho]));
      for (const papel of ["admin", "rh", "ti", "gerente"] as const) {
        const u = await db.usuario({ papel });
        expect(await db.como(u, (c) => c.numero("select count(*) from storage.objects where bucket_id = 'entrada'"))).toBe(0);
        await expect(db.como(u, (c) => c.linhas("insert into storage.objects (bucket_id, name, version) values ('entrada', 'pessoa/x/y', 'v')"))).rejects.toThrow("row-level security");
        expect(await db.como(u, (c) => c.atingiu("delete from storage.objects where bucket_id = 'entrada'"))).toBe(0);
      }
      expect(await db.numero("select count(*) from storage.objects where bucket_id = 'entrada'")).toBe(1);
      expect(await db.linhas("select public, file_size_limit::int as limite from storage.buckets where id = 'entrada'")).toEqual([{ public: false, limite: 41943040 }]);
    }));
});
