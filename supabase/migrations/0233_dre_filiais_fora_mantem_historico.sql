-- 0233 — DRE: as filiais fora da DRE (0141) deixam de perder o que já estava gravado.
-- A trava da 0141 ignorava só INSERT e UPDATE. Importar de novo um mês antigo, ou digitar um valor nessas filiais, apaga
-- antes de gravar: o DELETE passava, o INSERT era ignorado e o histórico sumia com mensagem de sucesso. A 0141 diz que
-- "os meses antigos ficam como estão".
--   1) a trava passa a valer também para DELETE (e para UPDATE que tira a linha de uma dessas filiais);
--   2) digitar valor numa dessas filiais é recusado com aviso, em vez de contar como gravado.
-- Nenhum dado é alterado aqui. Manutenção por SQL: alter table public.dre_contabil disable trigger t_a_filial_bloqueada.

create or replace function private.dre_filial_bloqueada_ignorar() returns trigger
language plpgsql security definer set search_path to 'private', 'public' as $$
begin
  if exists (select 1 from public.dre_filiais_bloqueadas f
              where (tg_op <> 'INSERT' and f.branch_id = old.branch_id) or (tg_op <> 'DELETE' and f.branch_id = new.branch_id)) then
    return null;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- o nome começa com "t_a_" para rodar antes dos outros gatilhos da tabela (o Postgres segue a ordem alfabética)
drop trigger if exists t_a_filial_bloqueada on public.dre_contabil;
create trigger t_a_filial_bloqueada
  before insert or update or delete on public.dre_contabil
  for each row execute function private.dre_filial_bloqueada_ignorar();

-- igual à da 0140, com a recusa no começo
create or replace function public.dre_contabil_lancar_manual(p_empresa text, p_competencia date, p_valores jsonb)
 returns integer
 language plpgsql
 set search_path to 'public'
as $function$
declare
  v record;
  n integer := 0;
  v_imp uuid;
  v_fora text;
begin
  if not ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador'))) then
    raise exception 'Só Administrador, Financeiro e Contador lançam a DRE.';
  end if;
  if p_competencia is null or extract(day from p_competencia) <> 1 then raise exception 'Mês inválido.'; end if;
  select string_agg(b.codigo, ', ' order by b.codigo) into v_fora
    from public.dre_filiais_bloqueadas f
    join public.branches b on b.id = f.branch_id
   where f.branch_id in (select nullif(x ->> 'branch_id', '')::uuid from jsonb_array_elements(p_valores) x);
  if v_fora is not null then
    raise exception 'Fora da DRE, não recebe valor: %. O que já estava gravado continua como está.', v_fora using errcode = 'P0001';
  end if;
  select importacao_id into v_imp from public.dre_contabil where empresa = p_empresa and competencia = p_competencia limit 1;
  if v_imp is null then
    insert into public.dre_contabil_importacoes (empresa, arquivo, meses, filiais, valores, avisos)
    values (p_empresa, 'Digitado no sistema', array[p_competencia], 0, 0, null)
    returning id into v_imp;
  end if;
  for v in select nullif(x ->> 'branch_id', '')::uuid as branch_id, x ->> 'linha' as linha, (x ->> 'valor')::numeric as valor,
                  nullif(left(x ->> 'formula', 500), '') as formula
             from jsonb_array_elements(p_valores) x loop
    if v.linha not in ('vendas', 'outras_receitas_brutas', 'devolucoes', 'impostos_vendas', 'comissoes', 'custo_mercadoria', 'ajuste_cmv',
                       'despesas_pessoal', 'despesas_administrativas', 'despesas_comerciais', 'outras_despesas', 'depreciacao',
                       'receita_financeira', 'outras_receitas', 'despesas_financeiras', 'ir_csll') then
      raise exception 'Conta da DRE inválida: %', v.linha;
    end if;
    delete from public.dre_contabil
     where empresa = p_empresa and competencia = p_competencia and linha = v.linha and branch_id is not distinct from v.branch_id
       and origem is distinct from 'trier_credito_devolucoes';
    insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id, manual, formula)
    values (p_empresa, v.branch_id, p_competencia, v.linha, round(v.valor, 2), v_imp, true, v.formula);
    n := n + 1;
  end loop;
  return n;
end;
$function$;
