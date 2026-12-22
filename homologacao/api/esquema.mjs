// Retrato do esquema public (tabelas, colunas, chaves, relações e funções), lido do catálogo como o PostgREST faz.

const SQL_TABELAS = `
select c.relname as nome, c.relkind in ('v', 'm') as view,
       (select coalesce(json_agg(json_build_object(
                 'nome', a.attname, 'tipo', format_type(a.atttypid, a.atttypmod), 'base', t.typname,
                 'json', t.typname in ('json', 'jsonb'), 'tsv', t.typname = 'tsvector',
                 'padrao', case when a.attidentity <> '' then format('nextval(%L)', pg_get_serial_sequence(format('%I.%I', n.nspname, c.relname), a.attname))
                                when a.attgenerated = '' then pg_get_expr(d.adbin, d.adrelid) end) order by a.attnum), '[]')
          from pg_attribute a
          join pg_type t on t.oid = a.atttypid
          left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
         where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as colunas,
       coalesce((select array_agg(a.attname::text order by k.ord) from pg_constraint p, unnest(p.conkey) with ordinality k(num, ord)
                   join pg_attribute a on a.attrelid = c.oid and a.attnum = k.num
                  where p.conrelid = c.oid and p.contype = 'p'), '{}') as pk
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'f', 'p') and not c.relispartition`;

const SQL_CHAVES = `
with unicas as (
  select conrelid, (select array_agg(k order by k) from unnest(conkey) k) as cols from pg_constraint where contype in ('p', 'u')
)
select tab.relname as tabela, alvo.relname as alvo, f.conname as nome,
       (select json_agg(json_build_array(a.attname, r.attname) order by x.ord)
          from unnest(f.conkey, f.confkey) with ordinality x(col, ref, ord)
          join pg_attribute a on a.attrelid = f.conrelid and a.attnum = x.col
          join pg_attribute r on r.attrelid = f.confrelid and r.attnum = x.ref) as colunas,
       exists (select 1 from unicas u where u.conrelid = f.conrelid and u.cols = (select array_agg(k order by k) from unnest(f.conkey) k)) as um_para_um
  from pg_constraint f
  join pg_class tab on tab.oid = f.conrelid
  join pg_class alvo on alvo.oid = f.confrelid
 where f.contype = 'f' and f.conparentid = 0
   and tab.relnamespace = 'public'::regnamespace and alvo.relnamespace = 'public'::regnamespace
 order by f.conrelid, f.conname`;

const SQL_FUNCOES = `
select p.proname as nome, p.provolatile as volatil, p.proretset as conjunto, p.provariadic > 0 as variadica,
       tn.nspname as ret_esquema, coalesce(comp.relname, t.typname) as ret_nome, t.typname = 'void' as ret_vazio,
       (t.typtype = 'c' or coalesce(p.proargmodes::text[] && '{t,b,o}', false)) as ret_composto,
       coalesce((select json_agg(json_build_object(
                   'nome', coalesce(p.proargnames[i], ''),
                   'tipo', case format_type(tipo, null) when 'bit' then 'bit varying' when 'bit[]' then 'bit varying[]'
                                when 'character' then 'bpchar' when 'character[]' then 'bpchar[]' else format_type(tipo, null) end,
                   'obrigatorio', ord <= p.pronargs - p.pronargdefaults,
                   'variadico', coalesce(p.proargmodes[i] = 'v', false)) order by ord)
          from (select i, tipo, row_number() over (order by i) as ord
                  from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) with ordinality x(tipo, i)
                 where coalesce(p.proargmodes[i], 'i') in ('i', 'b', 'v')) a), '[]') as parametros,
       coalesce(p.proconfig, '{}') as config
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join pg_type t on t.oid = p.prorettype
  join pg_namespace tn on tn.oid = t.typnamespace
  left join pg_class comp on comp.oid = t.typrelid
 where n.nspname = 'public' and p.prokind = 'f' and t.typname not in ('trigger', 'event_trigger')
 order by p.proname, p.pronargs desc`;

const SQL_PAPEIS = `select rolname as papel, rolconfig as config from pg_roles where rolname in ('anon', 'authenticated', 'service_role') and rolconfig is not null`;

/** Relações de cada tabela, nos dois sentidos, mais as muitos-para-muitos por tabela de ligação. */
function montarRelacoes(chaves, tabelas) {
  const relacoes = new Map();
  const por = (t) => relacoes.get(t) ?? relacoes.set(t, []).get(t);
  const m2o = [];
  for (const f of chaves) {
    const propria = f.tabela === f.alvo;
    const ida = { origem: f.tabela, alvo: f.alvo, propria, tipo: f.um_para_um ? "O2O" : "M2O", nome: f.nome, colunas: f.colunas };
    por(f.tabela).push(ida);
    por(f.alvo).push({ origem: f.alvo, alvo: f.tabela, propria, tipo: f.um_para_um ? "O2O" : "O2M", nome: f.nome, colunas: f.colunas.map(([a, b]) => [b, a]) });
    if (!f.um_para_um) m2o.push(ida);
  }
  const porTabela = Map.groupBy(m2o, (r) => r.origem);
  for (const [ligacao, idas] of porTabela) {
    const pk = new Set(tabelas.get(ligacao)?.pk ?? []);
    for (const a of idas) for (const b of idas) {
      if (a.nome === b.nome || ![...a.colunas, ...b.colunas].every(([c]) => pk.has(c))) continue;
      por(a.alvo).push({
        origem: a.alvo, alvo: b.alvo, propria: a.alvo === b.alvo, tipo: "M2M",
        ligacao: { tabela: ligacao, nome1: a.nome, nome2: b.nome, colunas1: a.colunas.map(([x, y]) => [y, x]), colunas2: b.colunas.map(([x, y]) => [y, x]) },
      });
    }
  }
  return relacoes;
}

export async function lerEsquema(db) {
  const tabelas = new Map();
  for (const t of (await db.query(SQL_TABELAS)).rows) tabelas.set(t.nome, { ...t, colunas: new Map(t.colunas.map((c) => [c.nome, c])) });
  const chaves = (await db.query(SQL_CHAVES)).rows;
  const funcoes = Map.groupBy((await db.query(SQL_FUNCOES)).rows, (f) => f.nome);
  const papeis = new Map((await db.query(SQL_PAPEIS)).rows.map((r) => [r.papel, r.config.map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)])]));
  return { tabelas, relacoes: montarRelacoes(chaves, tabelas), funcoes, papeis, lidoEm: Date.now() };
}
