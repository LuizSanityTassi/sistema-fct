import { describe, expect, it } from "vitest";
import { emTransacao, type Banco, type Papel, type Usuario } from "../apoio/banco";

// Como a regra cdif_sel era até a 0377: a nova tem de mostrar exatamente as mesmas linhas.
const REGRA_ANTIGA = `(select private.sou_admin()) or (select private.tem_papel('financeiro'))
  or (classe = 'quebra' and ((select private.tem_papel('rh')) or private.pode_ver_quebra(employee_id, gestor_id, branch_id) or private.coordena_filial(branch_id)))`;

describe("quebras de caixa: a regra rápida mostra o mesmo que a antiga", () => {
  it("para todo perfil, com e sem filial, filial extra, regional, funcionário e conta desativada", () =>
    emTransacao(async (db) => {
      await db.linhas("delete from public.caixa_diferencas");
      const lojas = [await db.filial({ regional: "Sul" }), await db.filial({ regional: "Sul" }), await db.filial({ regional: "Serra" }), await db.filial()];
      const pessoas: string[] = [];
      const pessoa = async () => {
        const id = await db.funcionario({ branchId: lojas[pessoas.length % 3] });
        pessoas.push(id);
        return id;
      };
      const papeis: Papel[] = ["admin", "diretor_geral", "diretor_comercial", "coordenadora_financeira", "consultoria", "rh", "ti", "financeiro", "contador", "coordenador", "gerente", "lider_loja", "manutencao", "compras", "marketing", "usuario", "relogio"];
      const quem: [string, Usuario][] = [];
      for (const papel of papeis) {
        quem.push([`${papel} sem nada`, await db.usuario({ papel })]);
        quem.push([`${papel} da loja 1`, await db.usuario({ papel, branchId: lojas[0], employeeId: await pessoa(), regional: "Sul" })]);
        quem.push([`${papel} desativado`, await db.usuario({ papel, branchId: lojas[0], employeeId: await pessoa(), regional: "Serra", ativo: false })]);
      }
      for (const papel of ["gerente", "lider_loja", "usuario", "coordenador"] as const) {
        quem.push([`${papel} com filiais extras`, await db.usuario({ papel, branchId: lojas[1], regional: "Serra", outrasFiliais: [lojas[2], lojas[3]] })]);
        quem.push([`${papel} só com filial extra`, await db.usuario({ papel, outrasFiliais: [lojas[3]] })]);
      }
      const gestores = [null, ...quem.filter(([n]) => /^(gerente|usuario|financeiro) /.test(n)).map(([, u]) => u.id)];
      let caixa = 0;
      const valores: [string, number, number, string | null, string | null][] = [];
      for (const loja of lojas)
        for (const gestor of gestores)
          for (const [quemFoi, diferenca] of [[null, -50], [null, 0], ...(gestor ? pessoas.slice(0, 2) : pessoas).map((p) => [p, 30] as const), [pessoas[0], 1]] as const)
            valores.push([loja, ++caixa, diferenca, quemFoi, gestor]);
      await db.linhas("insert into public.caixa_diferencas (branch_id, numero_caixa, dia, nome_operador, informado, diferenca, employee_id, gestor_id) select v.loja, v.caixa, '2026-11-10', 'Operador', 100, v.dif, v.pessoa, v.gestor from unnest($1::uuid[], $2::int[], $3::numeric[], $4::uuid[], $5::uuid[]) v(loja, caixa, dif, pessoa, gestor)", [0, 1, 2, 3, 4].map((i) => valores.map((v) => v[i])));

      const ids = (sql: string) => (c: Banco) => c.valor<string[] | null>(sql);
      const ver = "select array_agg(numero_caixa order by numero_caixa) from public.caixa_diferencas";
      const nova: Record<string, unknown> = {};
      for (const [nome, u] of quem) nova[nome] = await db.como(u, ids(ver));
      await db.linhas(`alter policy cdif_sel on public.caixa_diferencas using (${REGRA_ANTIGA})`);
      const antiga: Record<string, unknown> = {};
      for (const [nome, u] of quem) antiga[nome] = await db.como(u, ids(ver));
      expect(nova).toEqual(antiga);

      // o teste só vale se os casos forem mesmo diferentes entre si
      const qtd = (n: string) => (nova[n] as number[] | null)?.length ?? 0;
      expect(qtd("admin sem nada")).toBe(caixa);
      expect(qtd("rh sem nada")).toBeGreaterThan(qtd("gerente da loja 1"));
      for (const n of ["gerente da loja 1", "lider_loja com filiais extras", "coordenador da loja 1", "usuario da loja 1"]) expect(qtd(n), n).toBeGreaterThan(0);
      for (const n of ["gerente desativado", "coordenador desativado", "ti sem nada", "relogio sem nada"]) expect(qtd(n), n).toBe(0);
      await expect(db.como(null, (c) => c.linhas("select * from private.minhas_quebras()"))).rejects.toThrow("permission denied");
    }));
});

describe("envios ao Omie por lote", () => {
  it("soma por planilha e, na API, por pessoa e minuto; pagina sem repetir e ignora o que foi desfeito", () =>
    emTransacao(async (db) => {
      await db.linhas("delete from public.conc_enviados_omie");
      const [ana, bia] = [await db.usuario({ papel: "financeiro" }), await db.usuario({ papel: "admin" })];
      const arquivo = await db.valor<string>("insert into public.conc_arquivos (tipo, nome, extensao, storage_path, tamanho, sha256, origem) values ('omie', 'lote.xlsx', 'xlsx', 'x', 1, 'lote-teste', 'upload') returning id");
      let n = 0;
      const enviar = (o: { em: string; por?: string | null; arq?: string | null; filial?: number | null; valor?: number; via?: string; desfeito?: boolean }) =>
        db.linhas("insert into public.conc_enviados_omie (chave, enviado_em, enviado_por, arquivo_id, via, empresa, filial, valor, desfeito_em) values ($1, $2, $3, $4, $5, 'varela', $6, $7, case when $8 then now() end)", [`t|${++n}`, o.em, o.por ?? null, o.arq ?? null, o.via ?? "api", o.filial ?? null, o.valor ?? 10, !!o.desfeito]);
      await enviar({ em: "2026-12-01T12:30:05Z", por: ana.id, filial: 2, valor: 10.5 });
      await enviar({ em: "2026-12-01T12:30:50Z", por: ana.id, filial: 1, valor: 1 });
      await enviar({ em: "2026-12-01T12:30:55Z", por: ana.id, filial: 9, valor: 99, desfeito: true });
      await enviar({ em: "2026-12-01T12:30:20Z", por: bia.id, filial: 1 });
      await enviar({ em: "2026-12-01T12:31:00Z", filial: null });
      await enviar({ em: "2026-12-02T10:00:00Z", por: bia.id, arq: arquivo, via: "planilha", filial: 5 });
      await enviar({ em: "2026-12-02T10:09:00Z", por: bia.id, arq: arquivo, via: "planilha", filial: 5 });
      const ler = (limite: number, pular: number) => db.como(ana, (c) => c.linhas("select lote, por, via, arquivo, qtd::int, valor::float, filiais, total::int from public.conc_envios_lotes($1, $2)", [limite, pular]));
      const todos = await ler(50, 0);
      const daApi = todos.filter((l) => l.via === "api");
      expect(todos.map((l) => l.total)).toEqual([4, 4, 4, 4]);
      expect(daApi.map((l) => [l.lote, l.qtd, l.valor, l.filiais])).toEqual([
        ["api:2026-12-01T12:31|sistema", 1, 10, []],
        [`api:2026-12-01T12:30|${ana.id}`, 2, 11.5, [1, 2]],
        [`api:2026-12-01T12:30|${bia.id}`, 1, 10, [1]],
      ]);
      expect(todos[0]).toMatchObject({ lote: `arq:${arquivo}`, arquivo: "lote.xlsx", qtd: 2, filiais: [5], via: "planilha" });
      const paginas = [...(await ler(2, 0)), ...(await ler(2, 2))].map((l) => l.lote);
      expect(paginas).toEqual(todos.map((l) => l.lote));
      // quem não lê a tabela não lê os lotes
      const gerente = await db.usuario({ papel: "gerente" });
      expect(await db.como(gerente, (c) => c.linhas("select * from public.conc_envios_lotes(50, 0)"))).toEqual([]);
      await expect(db.como(null, (c) => c.linhas("select * from public.conc_envios_lotes(50, 0)"))).rejects.toThrow("permission denied");
    }));
});

describe("data dos dados", () => {
  const FONTES = ["caixa-omie", "caixa-trier", "click-indicadores", "compras-trier", "conciliacao", "crm-bunker", "pagar-omie", "retiradas-trier", "vendas-hoje", "vendas-trier"];

  it("traz as mesmas datas da Saúde das integrações, para qualquer conta ativa", () =>
    emTransacao(async (db) => {
      await db.linhas("insert into public.fin_caixa_omie_dias (empresa, data, movimentos, coletado_em) values ('varela', '2026-12-01', 1, '2026-12-01T10:00Z'), ('nazario', '2026-12-02', 1, '2026-12-02T10:00Z')");
      await db.linhas("insert into public.conc_conciliacoes (titulo, criado_em, fil_min, fil_max) values ('Automática de teste', '2026-12-03T10:00Z', 1, 112), ('Feita à mão', '2026-12-04T10:00Z', 1, 112)");
      const doVigia = await db.como("servico", (s) => s.valor<{ dados: Record<string, string | null> }>("select public.integracoes_sinais()"));
      const u = await db.usuario({ papel: "usuario" });
      const linhas = await db.como(u, (c) => c.linhas<{ fonte: string; em: Date | null }>("select fonte, em from public.dados_atualizacao($1)", [FONTES]));
      const em = (v: string | Date | null) => (v ? new Date(v).getTime() : null);
      expect([doVigia.dados["caixa-omie"], doVigia.dados.conciliacao].map((v) => em(v))).toEqual([Date.parse("2026-12-01T10:00Z"), Date.parse("2026-12-03T10:00Z")]);
      expect(Object.fromEntries(linhas.map((l) => [l.fonte, em(l.em)]))).toEqual(Object.fromEntries(FONTES.map((f) => [f, em(doVigia.dados[f])])));
    }));

  it("diz se há incidente aberto, sem o motivo; conta desativada e sem login não leem", () =>
    emTransacao(async (db) => {
      await db.linhas("delete from public.integracao_incidentes");
      const item = (integracao: string, nome: string) => ({ integracao, nome, area: "financeiro", estado: "falha", motivo: "segredo", problema: true, normal: false });
      await db.como("servico", (s) => s.linhas("select public.integracao_incidentes_atualizar($1::jsonb)", [JSON.stringify([item("retorno:um", "Retorno do banco: Um"), item("vendas-hoje", "Vendas de hoje")])]));
      const ler = "select fonte, parado_desde is not null as parado from public.dados_atualizacao($1) order by fonte";
      const u = await db.usuario({ papel: "gerente" });
      expect(await db.como(u, (c) => c.linhas(ler, [["vendas-hoje", "vendas-trier"]]))).toEqual([{ fonte: "vendas-hoje", parado: true }, { fonte: "vendas-trier", parado: false }]);
      expect(await db.como(u, (c) => c.linhas(ler, [["retorno"]]))).toEqual([{ fonte: "Retorno do banco: Um", parado: true }]);
      await expect(db.como(await db.usuario({ papel: "admin", ativo: false }), (c) => c.linhas(ler, [["retorno"]]))).rejects.toThrow("Conta sem acesso");
      await expect(db.como(null, (c) => c.linhas(ler, [["retorno"]]))).rejects.toThrow("permission denied");
    }));
});
