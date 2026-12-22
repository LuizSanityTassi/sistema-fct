// As funções como eram antes da 0231, tiradas do próprio arquivo de migração, para comparar o resultado novo com o antigo.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const migracao = (nome: string) => readFileSync(fileURLToPath(new URL(`../../supabase/migrations/${nome}`, import.meta.url)), "utf8").replaceAll("\r\n", "\n");

function funcao(arquivo: string, nome: string, fim: string, novoNome: string) {
  const sql = migracao(arquivo);
  const i = sql.indexOf(`create or replace function public.${nome}(`);
  const f = sql.indexOf(fim, i);
  if (i < 0 || f < 0) throw new Error(`${nome} não está mais em ${arquivo}`);
  return sql.slice(i, f + fim.length).replace(`public.${nome}(`, `public.${novoNome}(`);
}

export const LISTA_ANTIGA = funcao("0022_conciliacao_fornecedores.sql", "conc_fornecedores_lista", "$$;", "antiga_fornecedores_lista");
export const BOLETOS_ANTIGA = funcao("0175_conc_fornecedores_rapido.sql", "conc_boletos_da_raiz", "$fn$;", "antiga_boletos_da_raiz");

/** Conciliações e itens inventados: `boletos` boletos, cada um presente em boa parte das `rodadas` conciliações. */
export const semear = (boletos: number, rodadas: number, fornecedores = 40) => `
  select setseed(0.42);
  insert into public.conc_conciliacoes (criado_em, fil_min, fil_max)
    select timestamptz '2026-12-01 09:10-03' + make_interval(days => n), 1, 10 from generate_series(1, ${rodadas}) n;
  insert into public.conc_itens (conciliacao_id, chave, grupo, categoria, filial, fornecedor, beneficiario, cnpj, barra, valor, vencimento, dados)
  select c.id, 'DDA' || b || '|1', (array['exato', 'aproximado', 'so_dda', 'so_trier'])[1 + floor(random() * 4)::int], 'TESTE', 1 + b % 9,
         'TITULO ' || b % ${fornecedores}, 'FORNECEDOR ' || b % ${fornecedores} || case when random() < 0.1 then ' LTDA' else '' end,
         case when b % 17 = 0 then null when b % 19 = 0 then '12.345'
              else overlay(overlay((10000000 + b % ${fornecedores})::text placing '.' from 3 for 0) placing '.' from 7 for 0) || '/000' || 1 + b % 3 || '-' || lpad((b % 3)::text, 2, '0') end,
         case when b % 23 = 0 and random() < 0.5 then null else lpad((b % 7)::text, 3, '0') || lpad(b::text, 41, '9') end,
         round((random() * 5000)::numeric, 2), date '2026-12-01' + b % 60, case when random() < 0.05 then '{"fora_padrao": true, "anomalias": ["valor"]}'::jsonb else '{}'::jsonb end
    from public.conc_conciliacoes c, generate_series(1, ${boletos}) b
   where random() < 0.8;`;
