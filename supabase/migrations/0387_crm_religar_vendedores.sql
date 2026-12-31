-- 0387 — CRM: liga sozinho o código novo do vendedor no Bunker ao código do Trier.
-- Em 12/12/2026 o Bunker trocou o código de todos os vendedores. A API não manda o código do Trier (só o CSV manda), então o CRM
-- passou a chegar "sem vendedor". A venda do dia de cada vendedor é a mesma nos dois sistemas: quem bate na mesma loja em 3 dias ou
-- mais, e pelo menos 3 vezes mais do que com qualquer outro vendedor, é a mesma pessoa. Conferido nos códigos antigos, que têm a
-- resposta, em quatro períodos de outubro a dezembro: 1.180 ligações iguais às do Bunker e nenhuma diferente. Quem não tem prova suficiente continua sem vendedor.
-- Só preenche linha SEM código; nenhum valor muda. Desfazer: ver private.crm_vendedores_ligados (o que foi ligado e quando).

create table if not exists private.crm_vendedores_ligados (
  vendedor_bunker integer primary key,
  vendedor_codigo text not null,
  vendedor_nome   text,
  dias_iguais     integer not null,
  linhas          integer not null default 0,
  ligado_em       timestamptz not null default now()
);
alter table private.crm_vendedores_ligados enable row level security;
revoke all on private.crm_vendedores_ligados from public, anon, authenticated;

create or replace function private.crm_religar_vendedores()
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_novos integer;
begin
  with sem as (
    select c.vendedor_bunker, c.branch_id, c.data, c.valor_vendas
      from public.crm_fidelizacao_dia c
     where c.vendedor_codigo is null and c.vendedor_bunker <> 0 and c.branch_id is not null and c.valor_vendas > 0
       and c.data >= (now() at time zone 'America/Sao_Paulo')::date - 60
  ), pares as (
    select s.vendedor_bunker, d.vendedor_codigo, max(d.vendedor_nome) as nome, count(*)::integer as dias
      from sem s
      join public.vendas_vendedor_dia d on d.branch_id = s.branch_id and d.data = s.data and d.venda > 0
       and abs(s.valor_vendas - d.venda) <= 0.02 * d.venda + 1
     group by 1, 2
  ), ordem as (
    select p.*, row_number() over b as n, coalesce(lead(p.dias) over b, 0) as segundo
      from pares p
    window b as (partition by p.vendedor_bunker order by p.dias desc, p.vendedor_codigo)
  ), ligar as (
    select o.vendedor_bunker, o.vendedor_codigo::text as vendedor_codigo, o.dias,
           coalesce((select c.vendedor_nome from public.crm_fidelizacao_dia c
                      where c.vendedor_codigo = o.vendedor_codigo::text and c.vendedor_nome is not null order by c.data desc limit 1), o.nome) as vendedor_nome
      from ordem o
     where o.n = 1 and o.dias >= 3 and o.dias >= 3 * o.segundo
  ), preenchidas as (
    update public.crm_fidelizacao_dia c
       set vendedor_codigo = l.vendedor_codigo, vendedor_nome = l.vendedor_nome
      from ligar l
     where c.vendedor_bunker = l.vendedor_bunker and c.vendedor_codigo is null
    returning c.vendedor_bunker
  )
  insert into private.crm_vendedores_ligados as v (vendedor_bunker, vendedor_codigo, vendedor_nome, dias_iguais, linhas)
  select l.vendedor_bunker, l.vendedor_codigo, l.vendedor_nome, l.dias, (select count(*) from preenchidas p where p.vendedor_bunker = l.vendedor_bunker)
    from ligar l
  on conflict (vendedor_bunker) do update
     set vendedor_codigo = excluded.vendedor_codigo, vendedor_nome = excluded.vendedor_nome, dias_iguais = excluded.dias_iguais,
         linhas = v.linhas + excluded.linhas, ligado_em = now();
  get diagnostics v_novos = row_count;
  return v_novos;
end;
$fn$;
revoke all on function private.crm_religar_vendedores() from public, anon, authenticated;

-- chamada pela importação do CRM (o robô, ou quem pode importar)
create or replace function public.crm_religar_vendedores()
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if not (coalesce((select auth.role()), '') = 'service_role' or coalesce((select private.sou_admin()), false) or coalesce((select private.tem_papel('financeiro')), false)) then
    raise exception 'Sem permissão para importar o CRM.';
  end if;
  return private.crm_religar_vendedores();
end;
$fn$;
revoke all on function public.crm_religar_vendedores() from public, anon;
grant execute on function public.crm_religar_vendedores() to authenticated, service_role;

-- os dias que já chegaram sem vendedor
select private.crm_religar_vendedores();
