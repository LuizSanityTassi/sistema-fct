-- Fornecedores do DDA: a situação atual de cada boleto passa a ficar guardada.
--
-- O mesmo boleto entra em toda conciliação em que ainda aparece. A lista de fornecedores (e a busca Ctrl+K, que usa a mesma
-- função) tirava "a leitura mais nova de cada boleto" de TODOS os itens de TODAS as conciliações, a cada consulta. Em
-- 22/12/2026 eram 943 mil linhas (851 MB) para menos de 60 mil boletos, e entram uns 11 mil por rodada: passou dos 8 s que o
-- usuário logado tem e a tela caía com "canceling statement due to statement timeout" (57014).
--
-- Agora essa leitura mais nova fica em conc_boletos_atuais, mantida pelo banco quando um item entra, muda ou sai. O tempo da
-- consulta depende de quantos boletos existem, e não de quantas conciliações já foram feitas. Os números são os mesmos:
-- testes/banco/fornecedores.test.ts compara com a view conc_boletos_vistos, que continua existindo. Nada é apagado.
-- Só a conciliação da FCT: a da GI tem tabelas e funções próprias (gi_conc_*) e não muda.
--
-- AO APLICAR: a carga inicial lê a tabela inteira uma vez e segura a gravação de itens enquanto isso. Aplicar fora do horário
-- da rodada automática (9h10 e 13h10). Voltar atrás: docs/auditoria/PLANO_DE_ROLLBACK.md.

create table if not exists public.conc_boletos_atuais (
  chave           text primary key,
  item_id         uuid not null,           -- o item (conc_itens) mais novo desta chave
  conciliacao_id  uuid not null,
  criado_em       timestamptz not null,    -- quando a conciliação desse item foi feita
  raiz            text not null,           -- 8 primeiros dígitos do CNPJ do beneficiário
  cnpj_num        text not null,
  banco           text not null,
  beneficiario    text,
  fornecedor      text,
  fornecedor_real text,
  valor           numeric(14,2) not null,
  vencimento      date,
  grupo           text not null,
  fora_padrao     boolean not null
);
comment on table public.conc_boletos_atuais is 'Leitura mais nova de cada boleto da conciliação DDA x Trier (FCT). Mantida por gatilhos de conc_itens; não gravar à mão. Refazer tudo: select private.conc_boletos_atuais_refazer(null).';

-- quem lê é quem já lia conc_itens; ninguém grava (só os gatilhos)
alter table public.conc_boletos_atuais enable row level security;
revoke all on public.conc_boletos_atuais from anon, authenticated;
grant select on public.conc_boletos_atuais to authenticated;
drop policy if exists cbat_sel on public.conc_boletos_atuais;
create policy cbat_sel on public.conc_boletos_atuais for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador')));

-- O que vale como boleto e como cada campo é lido (as mesmas condições e contas da view conc_boletos_vistos). Um lugar só.
create or replace view private.conc_itens_boleto as
select i.chave, i.id as item_id, i.conciliacao_id, left(n.cnpj, 8) as raiz, n.cnpj as cnpj_num, left(i.barra, 3) as banco, i.beneficiario, i.fornecedor,
       i.fornecedor_real, i.valor, i.vencimento, i.grupo, coalesce((i.dados ->> 'fora_padrao')::boolean, false) as fora_padrao
  from public.conc_itens i
 cross join lateral (select regexp_replace(coalesce(i.cnpj, ''), '\D', '', 'g') as cnpj) n
 where i.barra is not null and length(n.cnpj) = 14;
revoke all on private.conc_itens_boleto from public, anon, authenticated;

-- Guarda os itens pedidos, cada um só se for o mais novo da sua chave (a conciliação mais nova; na mesma, o maior id).
create or replace function private.conc_boletos_atuais_guardar(p_itens uuid[])
returns void language sql security definer set search_path = public as $$
  insert into public.conc_boletos_atuais as a
         (chave, item_id, conciliacao_id, criado_em, raiz, cnpj_num, banco, beneficiario, fornecedor, fornecedor_real, valor, vencimento, grupo, fora_padrao)
  select distinct on (b.chave)
         b.chave, b.item_id, b.conciliacao_id, c.criado_em, b.raiz, b.cnpj_num, b.banco, b.beneficiario, b.fornecedor, b.fornecedor_real, b.valor, b.vencimento, b.grupo, b.fora_padrao
    from private.conc_itens_boleto b
    join public.conc_conciliacoes c on c.id = b.conciliacao_id
   where b.item_id = any (p_itens)
   order by b.chave, c.criado_em desc, b.item_id desc
  on conflict (chave) do update
     set item_id = excluded.item_id, conciliacao_id = excluded.conciliacao_id, criado_em = excluded.criado_em, raiz = excluded.raiz,
         cnpj_num = excluded.cnpj_num, banco = excluded.banco, beneficiario = excluded.beneficiario, fornecedor = excluded.fornecedor,
         fornecedor_real = excluded.fornecedor_real, valor = excluded.valor, vencimento = excluded.vencimento, grupo = excluded.grupo,
         fora_padrao = excluded.fora_padrao
   where (excluded.criado_em, excluded.item_id) >= (a.criado_em, a.item_id);
$$;

-- Relê do histórico as chaves pedidas (null = todas).
create or replace function private.conc_boletos_atuais_refazer(p_chaves text[])
returns void language plpgsql security definer set search_path = public as $$
declare
  v_faltam text[] := p_chaves;
  v_itens  uuid[];
  v_conc   record;
begin
  if p_chaves is null then
    delete from public.conc_boletos_atuais where true; -- o Supabase recusa DELETE sem WHERE no que vem pela API
    perform private.conc_boletos_atuais_guardar(array(
      select distinct on (b.chave) b.item_id
        from private.conc_itens_boleto b
        join public.conc_conciliacoes c on c.id = b.conciliacao_id
       order by b.chave, c.criado_em desc, b.item_id desc));
    return;
  end if;
  delete from public.conc_boletos_atuais where chave = any (p_chaves);

  -- Muitas chaves de uma vez só acontece quando uma conciliação inteira sai, e aí a leitura anterior está nas vizinhas. Ir da
  -- mais nova para trás lê poucas linhas, todas juntas no disco; reler o histórico de milhares de boletos passava dos 8 s.
  if cardinality(p_chaves) > 300 then
    for v_conc in select array_agg(id) as ids from public.conc_conciliacoes group by criado_em order by criado_em desc limit 8 loop
      with lidos as materialized (select b.item_id, b.chave from private.conc_itens_boleto b where b.conciliacao_id = any (v_conc.ids))
      select array_agg(l.item_id) into v_itens from lidos l join unnest(v_faltam) f (chave) on f.chave = l.chave;
      continue when v_itens is null;
      perform private.conc_boletos_atuais_guardar(v_itens);
      select array_agg(f.chave) into v_faltam
        from unnest(v_faltam) f (chave) left join public.conc_boletos_atuais a on a.chave = f.chave where a.chave is null;
      exit when v_faltam is null;
    end loop;
  end if;

  if v_faltam is not null then
    perform private.conc_boletos_atuais_guardar(array(select b.item_id from private.conc_itens_boleto b where b.chave = any (v_faltam)));
  end if;
end $$;

-- Itens novos: só comparam com o que está guardado, sem reler o histórico.
create or replace function private.conc_boletos_atuais_entrou()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform private.conc_boletos_atuais_guardar(array(select id from novos where barra is not null));
  return null;
end $$;

-- Item alterado: relê só as chaves em que mudou algo que esta tabela guarda (marcar como enviado, por exemplo, não muda nada aqui).
create or replace function private.conc_boletos_atuais_mudou()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_chaves text[];
begin
  select array_agg(distinct x.chave) into v_chaves
    from antigos v
    join novos n on n.id = v.id
    cross join lateral (values (v.chave), (n.chave)) x (chave)
   where (v.chave, v.conciliacao_id, v.barra, v.cnpj, v.beneficiario, v.fornecedor, v.fornecedor_real, v.valor, v.vencimento, v.grupo, v.dados ->> 'fora_padrao')
         is distinct from
         (n.chave, n.conciliacao_id, n.barra, n.cnpj, n.beneficiario, n.fornecedor, n.fornecedor_real, n.valor, n.vencimento, n.grupo, n.dados ->> 'fora_padrao');
  if v_chaves is not null then
    perform private.conc_boletos_atuais_refazer(v_chaves);
  end if;
  return null;
end $$;

-- Item (ou conciliação inteira) apagado: volta a valer a leitura anterior, só para os boletos em que o apagado era o mais novo.
create or replace function private.conc_boletos_atuais_saiu()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_chaves text[];
begin
  select array_agg(a.chave) into v_chaves from antigos v join public.conc_boletos_atuais a on a.chave = v.chave and a.item_id = v.id;
  if v_chaves is not null then
    perform private.conc_boletos_atuais_refazer(v_chaves);
  end if;
  return null;
end $$;

create or replace function private.conc_boletos_atuais_esvaziou()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.conc_boletos_atuais where true;
  return null;
end $$;

revoke all on function private.conc_boletos_atuais_guardar(uuid[]), private.conc_boletos_atuais_refazer(text[]), private.conc_boletos_atuais_entrou(), private.conc_boletos_atuais_mudou(),
  private.conc_boletos_atuais_saiu(), private.conc_boletos_atuais_esvaziou() from public, anon, authenticated;

-- os gatilhos vêm antes da carga: criar gatilho segura a gravação da tabela até o fim da transação, então nada escapa entre os dois
drop trigger if exists conc_itens_atuais_entrou on public.conc_itens;
create trigger conc_itens_atuais_entrou after insert on public.conc_itens
  referencing new table as novos for each statement execute function private.conc_boletos_atuais_entrou();
drop trigger if exists conc_itens_atuais_mudou on public.conc_itens;
create trigger conc_itens_atuais_mudou after update on public.conc_itens
  referencing old table as antigos new table as novos for each statement execute function private.conc_boletos_atuais_mudou();
drop trigger if exists conc_itens_atuais_saiu on public.conc_itens;
create trigger conc_itens_atuais_saiu after delete on public.conc_itens
  referencing old table as antigos for each statement execute function private.conc_boletos_atuais_saiu();
drop trigger if exists conc_itens_atuais_esvaziou on public.conc_itens;
create trigger conc_itens_atuais_esvaziou after truncate on public.conc_itens
  for each statement execute function private.conc_boletos_atuais_esvaziou();

select private.conc_boletos_atuais_refazer(null);
create index if not exists conc_boletos_atuais_raiz_idx on public.conc_boletos_atuais (raiz);
analyze public.conc_boletos_atuais;

-- Lista de fornecedores: mesmos campos, filtros e limite de antes. Só o desempate ficou definido (antes, com a data igual, a ordem
-- e o nome mostrado dependiam da ordem em que o banco lia as linhas).
create or replace function public.conc_fornecedores_lista(p_q text default null, p_limite integer default 200)
returns table (
  raiz text, nome text, qtd bigint, total numeric, cnpjs bigint, bancos bigint,
  exatos bigint, divergencias bigint, fora_padrao bigint,
  primeiro timestamptz, ultimo timestamptz, ultimo_venc date
)
language sql stable security invoker
set search_path = public
as $$
  with q as (select nullif(trim(coalesce(p_q, '')), '') as txt,
                    nullif(regexp_replace(coalesce(p_q, ''), '\D', '', 'g'), '') as num)
  select b.raiz,
         (array_agg(b.beneficiario order by b.criado_em desc, b.chave))[1] as nome,
         count(*)                                                  as qtd,
         sum(b.valor)                                              as total,
         count(distinct b.cnpj_num)                                as cnpjs,
         count(distinct b.banco)                                   as bancos,
         count(*) filter (where b.grupo = 'exato')                 as exatos,
         count(*) filter (where b.grupo in ('aproximado', 'so_dda')) as divergencias,
         count(*) filter (where b.fora_padrao)                     as fora_padrao,
         min(b.criado_em)                                          as primeiro,
         max(b.criado_em)                                          as ultimo,
         max(b.vencimento)                                         as ultimo_venc
    from public.conc_boletos_atuais b, q
   where q.txt is null
      or b.beneficiario ilike '%' || q.txt || '%'
      or b.fornecedor   ilike '%' || q.txt || '%'
      or b.fornecedor_real ilike '%' || q.txt || '%'
      or (q.num is not null and b.cnpj_num like '%' || q.num || '%')
   group by b.raiz
   order by max(b.criado_em) desc, sum(b.valor) desc, b.raiz
   limit greatest(1, least(coalesce(p_limite, 200), 1000))
$$;

-- Boletos dos fornecedores pedidos (ficha do fornecedor e histórico usado na rodada automática): mesmas colunas e mesma regra de
-- leitura da 0175; o que muda é não reler as situações antigas de cada boleto.
create or replace function public.conc_boletos_da_raiz(p_raizes text[])
returns setof public.conc_boletos_vistos
language plpgsql
stable
security definer
set search_path = public
as $fn$
begin
  if not (private.sou_admin() or private.tem_papel('financeiro', 'contador')
          or current_setting('role', true) = 'service_role'
          or (current_setting('role', true) in ('none', '') and session_user in ('postgres', 'supabase_admin'))) then
    return;
  end if;
  return query
    select i.chave, i.conciliacao_id, a.criado_em, a.cnpj_num, a.raiz, a.banco,
           i.beneficiario, i.fornecedor, i.fornecedor_real, i.valor, i.vencimento, i.filial, i.grupo, i.categoria,
           a.fora_padrao, i.dados -> 'anomalias'
      from public.conc_boletos_atuais a
      join public.conc_itens i on i.id = a.item_id
     where a.raiz = any (p_raizes)
     order by i.chave;
end;
$fn$;
revoke all on function public.conc_boletos_da_raiz(text[]) from public, anon;
grant execute on function public.conc_boletos_da_raiz(text[]) to authenticated;
