-- 0378 — Quebras de caixa e envios ao Omie mais rápidos; data da última atualização dos dados.
--
-- 1. cdif_sel (quem lê caixa_diferencas): as MESMAS pessoas veem as MESMAS linhas. Antes duas funções rodavam para cada linha da tabela
--    (gerente esperava mais de 1 segundo por contagem, em toda tela, por causa do aviso de pendências). Agora o banco pergunta uma vez
--    só "quem sou eu e quais são as minhas filiais" e compara. As funções antigas continuam existindo: outras regras usam.
-- 2. conc_envios_lotes: os envios ao Omie já somados por lote, por página. A tela lia envio por envio, até 20 mil, e escondia os mais
--    antigos. Respeita a regra de leitura da tabela (security invoker).
-- 3. dados_atualizacao: quando cada robô gravou dado pela última vez e se há incidente aberto. Só datas e situação, sem valor, nome de
--    arquivo ou motivo: por isso qualquer pessoa com conta ativa pode ler. Os incidentes em si continuam restritos.
--
-- Funciona com o código antigo. Pode rodar de novo. Nenhum dado muda.
-- Desfazer: recriar cdif_sel como estava (está no fim deste arquivo, em comentário); drop function public.conc_envios_lotes(integer, integer),
-- public.dados_atualizacao(text[]), private.minhas_quebras().

-- ---------- 1. quebras de caixa ----------

-- O que a pessoa logada alcança nas quebras. Conta desativada: nenhuma linha.
create or replace function private.minhas_quebras()
returns table (gestor uuid, funcionario uuid, lojas uuid[], regional uuid[])
language sql
stable
security definer
set search_path = ''
as $$
  select p.id,
         p.employee_id,
         -- quebra sem gestor definido: o gerente (ou líder) da loja responde por ela
         case when p.papel::text in ('gerente', 'lider_loja')
              then array(select p.branch_id where p.branch_id is not null union select u.branch_id from public.user_branch_access u where u.user_id = p.id)
              else '{}'::uuid[] end,
         case when p.papel::text = 'coordenador' and p.regional is not null
              then array(select b.id from public.branches b where b.regional = p.regional)
              else '{}'::uuid[] end
    from public.profiles p
   where p.id = (select auth.uid()) and p.ativo
$$;
revoke all on function private.minhas_quebras() from public, anon;
grant execute on function private.minhas_quebras() to authenticated, service_role;

alter policy cdif_sel on public.caixa_diferencas using (
  (select private.sou_admin())
  or (select private.tem_papel('financeiro'))
  or (classe = 'quebra' and (
    (select private.tem_papel('rh'))
    or gestor_id = (select m.gestor from private.minhas_quebras() m)
    or (gestor_id is null and branch_id = any ((select m.lojas from private.minhas_quebras() m)::uuid[]))
    or employee_id = (select m.funcionario from private.minhas_quebras() m)
    or branch_id = any ((select m.regional from private.minhas_quebras() m)::uuid[])
  ))
);

-- ---------- 2. envios ao Omie ----------

-- Lote: a planilha gerada ou, pela API, o que a mesma pessoa mandou no mesmo minuto. O código do lote é o que "Desfazer" recebe.
create or replace function public.conc_envios_lotes(p_limite integer default 50, p_pular integer default 0)
returns table (lote text, quando timestamptz, por text, via text, arquivo_id uuid, arquivo text, qtd bigint, valor numeric, filiais integer[], empresa text, total bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with lotes as (
    select case when e.arquivo_id is not null then 'arq:' || e.arquivo_id::text
                else 'api:' || to_char(e.enviado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') || '|' || coalesce(e.enviado_por::text, 'sistema') end as lote,
           max(e.enviado_em) as quando,
           (array_agg(e.enviado_por order by e.enviado_em desc, e.chave))[1] as quem,
           (array_agg(e.via order by e.enviado_em desc, e.chave))[1] as via,
           (array_agg(e.empresa order by e.enviado_em desc, e.chave))[1] as empresa,
           (array_agg(e.arquivo_id))[1] as arquivo_id,
           count(*) as qtd,
           coalesce(sum(e.valor), 0) as valor,
           coalesce(array_agg(distinct e.filial::integer) filter (where e.filial is not null), '{}') as filiais
      from public.conc_enviados_omie e
     where e.desfeito_em is null
     group by 1
  ), pagina as (
    select l.*, count(*) over () as total
      from lotes l
     order by l.quando desc, l.lote
     limit least(greatest(coalesce(p_limite, 50), 1), 200) offset greatest(coalesce(p_pular, 0), 0)
  )
  select g.lote, g.quando, p.nome, g.via, g.arquivo_id, a.nome, g.qtd, g.valor, g.filiais, g.empresa, g.total
    from pagina g
    left join public.profiles p on p.id = g.quem
    left join public.conc_arquivos a on a.id = g.arquivo_id
   order by g.quando desc, g.lote
$$;
revoke all on function public.conc_envios_lotes(integer, integer) from public, anon;
grant execute on function public.conc_envios_lotes(integer, integer) to authenticated, service_role;

-- ---------- 3. data dos dados ----------

-- As datas são as mesmas de integracoes_sinais() (um teste confere). 'retorno' traz os retornos do banco com incidente aberto.
create or replace function public.dados_atualizacao(p_fontes text[])
returns table (fonte text, em timestamptz, parado_desde timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.ativo) then
    raise exception 'Conta sem acesso.' using errcode = '42501';
  end if;
  return query
  select f.fonte,
         case f.fonte
           when 'caixa-omie' then (select min(t.em) from (select max(d.coletado_em) as em from public.fin_caixa_omie_dias d group by d.empresa) t)
           when 'caixa-trier' then (select max(c.coletado_em) from public.caixa_coletas c where c.status = 'ok' and c.coletado_por is null)
           when 'click-indicadores' then (select max(c.terminado_em) from public.click_coletas c where c.ok)
           when 'compras-trier' then (select max(i.criado_em) from public.cmp_importacoes i where i.tipo = 'notas' and i.resumo ->> 'origem' = 'robo' and not (i.resumo ? 'erro'))
           when 'conciliacao' then (select max(c.criado_em) from public.conc_conciliacoes c where c.titulo like 'Automática%')
           when 'crm-bunker' then (select max(i.criado_em) from public.crm_importacoes i where i.criado_por_nome = 'Robô do Bunker')
           when 'pagar-omie' then (select min(t.em) from (select max(i.criado_em) as em from public.fin_fluxo_pagar_importacoes i group by i.empresa) t)
           when 'retiradas-trier' then (select max(m.coletado_em) from public.caixa_movimentos_coletas m where m.erro is null)
           when 'vendas-hoje' then (select max(v.coletado_em) from public.vendas_coletas v where v.status = 'ok' and v.parcial)
           when 'vendas-trier' then (select max(v.coletado_em) from public.vendas_coletas v where v.status = 'ok' and not v.parcial)
         end,
         (select i.aberto_em from public.integracao_incidentes i where i.integracao = f.fonte and i.normalizado_em is null)
    from (select distinct u.v as fonte from unnest(p_fontes[1:20]) as u(v) where u.v is not null and u.v <> 'retorno') f
  union all
  select i.nome, null::timestamptz, i.aberto_em
    from public.integracao_incidentes i
   where 'retorno' = any (p_fontes) and i.integracao like 'retorno:%' and i.normalizado_em is null;
end $$;
revoke all on function public.dados_atualizacao(text[]) from public, anon;
grant execute on function public.dados_atualizacao(text[]) to authenticated, service_role;

-- cdif_sel como estava:
-- alter policy cdif_sel on public.caixa_diferencas using (
--   (select private.sou_admin()) or (select private.tem_papel('financeiro'))
--   or (classe = 'quebra' and ((select private.tem_papel('rh')) or private.pode_ver_quebra(employee_id, gestor_id, branch_id) or private.coordena_filial(branch_id))));
