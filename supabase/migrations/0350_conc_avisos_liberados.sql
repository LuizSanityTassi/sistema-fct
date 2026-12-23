-- DDA x Trier: o aviso de banco, CNPJ ou fornecedor novo só some quando alguém confere e libera.
--
-- Por quê: a comparação com o histórico do fornecedor contava o próprio boleto e os outros que ainda estavam com o mesmo aviso.
-- Na conciliação seguinte o aviso sumia sozinho e o envio à Omie deixava de travar.
--
-- conc_avisos_liberados: o que uma pessoa conferiu com o fornecedor (o banco, o CNPJ ou o próprio fornecedor). Desfazer não apaga:
-- fica quem desfez e quando, e o aviso volta na conciliação seguinte.
-- conc_fornecedor_habitos: o que já é conhecido de cada fornecedor, sem os boletos cuja última leitura ainda tem o aviso, e com o
-- menor e o maior código dos boletos que mostraram cada valor (para a comparação não contar o próprio boleto).
--
-- Funciona com o código antigo: ele chama conc_fornecedor_historico, que não muda. O código novo sem esta migração usa essa função
-- e fica como antes. As contagens e os limites (5 boletos, R$ 2.000, percentuais) são os mesmos.
-- Desfazer: drop function public.conc_fornecedor_habitos(text[], boolean); drop table public.conc_avisos_liberados;

create table if not exists public.conc_avisos_liberados (
  id uuid primary key default gen_random_uuid(),
  raiz text not null check (raiz ~ '^\d{8}$'),
  tipo text not null check (tipo in ('banco', 'cnpj', 'fornecedor')),
  valor text not null check (valor ~ '^\d{3,14}$'),
  chave text check (length(chave) <= 80),
  conciliacao_id uuid references public.conc_conciliacoes (id) on delete set null,
  observacao text check (length(observacao) <= 300),
  liberado_em timestamptz not null default now(),
  liberado_por uuid references public.profiles (id) on delete set null,
  desfeito_em timestamptz,
  desfeito_por uuid references public.profiles (id) on delete set null
);
comment on table public.conc_avisos_liberados is 'Banco, CNPJ ou fornecedor novo que alguém conferiu e liberou na conciliação DDA x Trier. valor: código do banco, CNPJ só com números ou a raiz do CNPJ. Desfazer preenche desfeito_em.';
create unique index if not exists conc_avisos_liberados_ativo on public.conc_avisos_liberados (raiz, tipo, valor) where desfeito_em is null;
create index if not exists conc_avisos_liberados_raiz_idx on public.conc_avisos_liberados (raiz);

alter table public.conc_avisos_liberados enable row level security;
drop policy if exists cavl_sel on public.conc_avisos_liberados;
create policy cavl_sel on public.conc_avisos_liberados for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador')));
-- cada um assina o que faz: ninguém libera nem desfaz em nome de outra pessoa
drop policy if exists cavl_ins on public.conc_avisos_liberados;
create policy cavl_ins on public.conc_avisos_liberados for insert to authenticated
  with check (((select private.sou_admin()) or (select private.tem_papel('financeiro'))) and liberado_por = (select auth.uid()) and desfeito_em is null);
drop policy if exists cavl_upd on public.conc_avisos_liberados;
create policy cavl_upd on public.conc_avisos_liberados for update to authenticated
  using (((select private.sou_admin()) or (select private.tem_papel('financeiro'))) and desfeito_em is null)
  with check (((select private.sou_admin()) or (select private.tem_papel('financeiro'))) and desfeito_em is not null and desfeito_por = (select auth.uid()));
revoke all on public.conc_avisos_liberados from anon, authenticated;
grant select, insert, update (desfeito_em, desfeito_por) on public.conc_avisos_liberados to authenticated;
grant select, insert, update, delete on public.conc_avisos_liberados to service_role;

-- p_gi: os boletos da conciliação GI (que está desligada) no lugar dos da FCT. O que foi liberado vale para as duas.
create or replace function public.conc_fornecedor_habitos(p_raizes text[], p_gi boolean default false)
returns table (raiz text, valores jsonb, habitos jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  with b as materialized (
    select t.raiz, t.chave, split_part(t.chave, '|', 1) as codigo, t.banco, t.cnpj_num, t.valor, t.vencimento, t.fora_padrao, coalesce(t.anomalias::text, '') as avisos
      from public.conc_boletos_da_raiz(p_raizes) t
     where not p_gi
    union all
    select t.raiz, t.chave, split_part(t.chave, '|', 1), t.banco, t.cnpj_num, t.valor, t.vencimento, t.fora_padrao, coalesce(t.anomalias::text, '')
      from public.gi_conc_boletos_vistos t
     where p_gi and t.raiz = any (p_raizes)
  ),
  -- a última palavra de alguém sobre cada valor: liberado vale sempre; desfeito não vale até liberarem de novo
  decisao as (
    select l.raiz, l.tipo, l.valor, bool_or(l.desfeito_em is null) as liberado
      from public.conc_avisos_liberados l
     where l.raiz = any (p_raizes)
     group by l.raiz, l.tipo, l.valor
  ),
  -- os mesmos trechos de TRECHO, em src/lib/conciliacao/anomalias.ts
  visto as (
    select b.raiz, x.tipo, x.valor, min(b.codigo) as de, max(b.codigo) as ate
      from b
     cross join lateral (values ('banco', b.banco, b.avisos like '%banco diferente do habitual%'),
                                ('cnpj', b.cnpj_num, b.avisos like '%CNPJ do beneficiário novo%'),
                                ('fornecedor', b.raiz, b.avisos like '%Fornecedor novo%')) x (tipo, valor, avisado)
     where not x.avisado
     group by b.raiz, x.tipo, x.valor
  ),
  habito as (
    select v.raiz, v.tipo, v.valor, v.de, v.ate from visto v
     where not exists (select 1 from decisao d where d.raiz = v.raiz and d.tipo = v.tipo and d.valor = v.valor)
    union all
    select d.raiz, d.tipo, d.valor, null, null from decisao d where d.liberado
  ),
  valor as (
    select x.raiz, jsonb_agg(jsonb_build_array(x.chave, x.valor) order by x.rn) as lista
      from (select b.raiz, b.chave, b.valor, row_number() over (partition by b.raiz order by b.vencimento desc nulls last, b.chave) as rn
              from b where not b.fora_padrao) x
     where x.rn <= 400
     group by x.raiz
  )
  select r.raiz, coalesce(v.lista, '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_array(h.tipo, h.valor, h.de, h.ate) order by h.tipo, h.valor) from habito h where h.raiz = r.raiz), '[]'::jsonb)
    from (select b.raiz from b union select d.raiz from decisao d) r
    left join valor v on v.raiz = r.raiz
$$;
comment on function public.conc_fornecedor_habitos(text[], boolean) is 'Por fornecedor (raiz do CNPJ): os valores dos últimos boletos e o que já é conhecido dele, em [tipo, valor, menor código, maior código]. Sem códigos = liberado por alguém.';
revoke all on function public.conc_fornecedor_habitos(text[], boolean) from public, anon;
grant execute on function public.conc_fornecedor_habitos(text[], boolean) to authenticated, service_role;
