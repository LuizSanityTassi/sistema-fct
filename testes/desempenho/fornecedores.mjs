// Mede a lista de fornecedores do DDA antes e depois da migração 0231, com dados inventados e as regras de acesso valendo.
// uso: node testes/desempenho/fornecedores.mjs 1001 5001 10001        (cada boleto aparece em 80% das conciliações)
//      RODADAS=20 node testes/desempenho/fornecedores.mjs 58000       (tamanho da produção em 22/12/2026: ~930 mil itens)
import { randomUUID } from "node:crypto";
import { BANCO_MODELO, cliente, copiarBanco, ligarPostgres, marcaDoBanco, prepararModelo } from "../../homologacao/banco.mjs";
import { BOLETOS_ANTIGA, LISTA_ANTIGA, semear } from "../apoio/fornecedores-antigos.ts";

const tamanhos = process.argv.slice(2).map(Number).filter((n) => n > 0);
const rodadas = Number(process.env.RODADAS ?? 16);
const BANCO = "desempenho";
const mediana = (v) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];

const servidor = await ligarPostgres();
try {
  const { hash } = await prepararModelo({ log: console.log });
  if ((await marcaDoBanco(BANCO)) !== hash) await copiarBanco(BANCO_MODELO, BANCO, hash);
  const tabela = [];
  for (const boletos of tamanhos.length ? tamanhos : [1001, 5001, 10001]) {
    const db = cliente(BANCO);
    await db.connect();
    try {
      await db.query("begin");
      const id = randomUUID();
      await db.query("insert into auth.users (id, email, aud, role) values ($1, $2, 'authenticated', 'authenticated')", [id, `${id}@teste.local`]);
      await db.query("update public.profiles set papel = 'financeiro', ativo = true where id = $1", [id]);
      await db.query(LISTA_ANTIGA);
      await db.query(BOLETOS_ANTIGA);
      let t = performance.now();
      await db.query(semear(boletos, rodadas, 230));
      const gravar = performance.now() - t;
      await db.query("analyze public.conc_itens; analyze public.conc_boletos_atuais;");
      const itens = Number((await db.query("select count(*) from public.conc_itens")).rows[0].count);
      const raizes = (await db.query("select distinct raiz from public.conc_boletos_atuais limit 50")).rows.map((r) => r.raiz);
      await db.query("select set_config('request.jwt.claims', $1, true), set_config('role', 'authenticated', true), set_config('statement_timeout', '0', true)", [JSON.stringify({ sub: id, role: "authenticated" })]);
      const medir = async (sql, valores) => {
        const tempos = [];
        for (let i = 0; i < 5 && (i < 2 || tempos.reduce((a, b) => a + b, 0) < 8000); i++) {
          t = performance.now();
          await db.query(sql, valores);
          tempos.push(performance.now() - t);
        }
        return Math.round(mediana(tempos) * 10) / 10;
      };
      const linha = {
        boletos,
        itens,
        "lista antes (ms)": await medir("select * from public.antiga_fornecedores_lista('', 300)"),
        "lista depois (ms)": await medir("select * from public.conc_fornecedores_lista('', 300)"),
        "Ctrl+K antes": await medir("select * from public.antiga_fornecedores_lista('fornecedor 12', 5)"),
        "Ctrl+K depois": await medir("select * from public.conc_fornecedores_lista('fornecedor 12', 5)"),
        "histórico 50 antes": await medir("select * from public.antiga_boletos_da_raiz($1)", [raizes]),
        "histórico 50 depois": await medir("select * from public.conc_boletos_da_raiz($1)", [raizes]),
        "gravar tudo (s)": Math.round(gravar / 100) / 10,
      };
      // as gravações do dia a dia, sem e com os gatilhos: uma rodada nova e a exclusão da mais nova (o pior caso de exclusão)
      await db.query("reset role");
      const gatilhos = (modo) => ["entrou", "mudou", "saiu"].map((g) => `alter table public.conc_itens ${modo} trigger conc_itens_atuais_${g};`).join(" ");
      const escritas = {
        "rodada nova": `with c as (insert into public.conc_conciliacoes (fil_min, fil_max) values (1, 10) returning id)
          insert into public.conc_itens (conciliacao_id, chave, grupo, categoria, filial, fornecedor, beneficiario, cnpj, barra, valor, vencimento, dados)
          select c.id, i.chave, i.grupo, i.categoria, i.filial, i.fornecedor, i.beneficiario, i.cnpj, i.barra, i.valor, i.vencimento, i.dados
            from c, public.conc_itens i where i.conciliacao_id = (select id from public.conc_conciliacoes order by criado_em desc limit 1)`,
        "excluir a mais nova": "delete from public.conc_conciliacoes where id = (select id from public.conc_conciliacoes order by criado_em desc limit 1)",
      };
      for (const [nome, sql] of Object.entries(escritas)) {
        for (const [quando, modo] of [["antes", "disable"], ["depois", "enable"]]) {
          await db.query(`savepoint medida; ${gatilhos(modo)}`);
          t = performance.now();
          const r = await db.query(sql);
          if (!r.rowCount) throw new Error(`${nome}: nada foi gravado`);
          linha[`${nome} ${quando} (s)`] = Math.round((performance.now() - t) / 10) / 100;
          await db.query("rollback to savepoint medida");
        }
      }
      // o que a migração faz uma vez, ao ser aplicada
      t = performance.now();
      await db.query("select private.conc_boletos_atuais_refazer(null)");
      linha["carga inicial (s)"] = Math.round((performance.now() - t) / 100) / 10;
      tabela.push(linha);
    } finally {
      await db.query("rollback").catch(() => {});
      await db.end();
    }
  }
  for (const l of tabela) console.log(JSON.stringify(l, null, 1));
} finally {
  await servidor.parar();
}
