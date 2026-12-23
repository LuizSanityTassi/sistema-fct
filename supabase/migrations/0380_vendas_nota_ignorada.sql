-- Nota lançada errada que continua no Trier/Bunker/Click, mas não conta no portal (pedido do TI em 23/12/2026).
--
-- F009, 11/12/2026, 17h10, cupom 235045, vendedor 2176: R$ 21.234,36, custo R$ 26.275,14, 361 unidades.
-- Os robôs apagam e regravam o período; por isso o desconto é feito por gatilho ANTES DE INSERIR em cada tabela, e vale para
-- toda releitura. O que já estava gravado é apagado e reinserido aqui mesmo, passando pelos mesmos gatilhos.
--
-- ATENÇÃO: se um dia a nota for cancelada no Trier, desative o registro (ativo = false) antes de buscar de novo, senão desconta duas vezes.
-- Para desfazer: update private.vendas_notas_ignoradas set ativo = false; e devolver as linhas guardadas em private.vendas_notas_ignoradas_bkp.
-- A DRE de dezembro também entra sem a nota (venda e custo), quando o mês for gravado.
-- Fora deste ajuste: a quebra de caixa que a nota gerou (quebra do Trier não se exclui: o financeiro abona).

create table private.vendas_notas_ignoradas (
  cod_venda bigint primary key,
  branch_id uuid not null,
  data date not null,
  hora smallint not null,
  vendedor_codigo integer not null,
  grupo_codigo integer not null,
  linha_click text not null,
  venda numeric not null,
  custo numeric not null,
  desconto numeric not null,
  unidades numeric not null,
  itens integer not null,
  cod_univend integer not null,
  vendedor_bunker integer not null,
  venda_crm numeric not null,
  custo_click numeric not null,
  produtos jsonb not null, -- {"cdprod": {"q": unidades, "v": venda, "c": custo no Click}}
  motivo text not null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create table private.vendas_notas_ignoradas_bkp (id bigserial primary key, cod_venda bigint not null, tabela text not null, linha jsonb not null, criado_em timestamptz not null default now());
revoke all on private.vendas_notas_ignoradas, private.vendas_notas_ignoradas_bkp from public, anon, authenticated;

with item as (
  select p.cod_externo as cdprod, sum(i.quantidade) as q, sum(i.val_total) as v, max(c.custo_un) as cu
    from public.crm_venda_itens i
    join public.crm_produtos p on p.cod_produto = i.cod_produto
    join public.click_produtos_mes c on c.cdprod = p.cod_externo and c.mes = date '2026-12-01' and c.filial = 9
   where i.cod_venda = 5086463
   group by 1
), tot as (
  select jsonb_object_agg(cdprod, jsonb_build_object('q', q, 'v', v, 'c', round(q * cu, 2))) as produtos, round(sum(q * cu), 2) as custo_click, sum(q) as q from item
)
insert into private.vendas_notas_ignoradas (cod_venda, branch_id, data, hora, vendedor_codigo, grupo_codigo, linha_click, venda, custo, desconto, unidades, itens,
  cod_univend, vendedor_bunker, venda_crm, custo_click, produtos, motivo)
select v.cod_venda, v.branch_id, v.data, 17, 2176, 106, 'PERFUMARIAS', 21234.36, 26275.14, 21441.53, 361,
       (select count(*) from public.crm_venda_itens i where i.cod_venda = v.cod_venda),
       v.cod_univend, v.vendedor_bunker, v.val_venda, t.custo_click, t.produtos, 'Nota lançada errada; não é venda (TI, 23/12/2026)'
  from public.crm_vendas v, tot t
 where v.cod_venda = 5086463 and t.q = 361;

-- Gatilhos -------------------------------------------------------------------------------------------------------------

create function private.nota_ignorada_filial_dia() returns trigger language plpgsql security definer set search_path = '' as $$
declare n private.vendas_notas_ignoradas;
begin
  for n in select * from private.vendas_notas_ignoradas x where x.ativo and x.branch_id = new.branch_id and x.data = new.data loop
    if new.venda >= n.venda and new.atendimentos >= 1 then
      new.atendimentos := new.atendimentos - 1;
      new.itens := new.itens - n.itens;
      new.unidades := new.unidades - n.unidades;
      new.valor_bruto := new.valor_bruto - n.venda - n.desconto;
      new.desconto := new.desconto - n.desconto;
      new.venda := new.venda - n.venda;
    end if;
  end loop;
  return new;
end $$;

create function private.nota_ignorada_grupo_dia() returns trigger language plpgsql security definer set search_path = '' as $$
declare n private.vendas_notas_ignoradas;
begin
  for n in select * from private.vendas_notas_ignoradas x where x.ativo and x.branch_id = new.branch_id and x.data = new.data and x.grupo_codigo = new.grupo_codigo loop
    if new.venda >= n.venda then
      new.quantidade := new.quantidade - n.unidades;
      new.venda := new.venda - n.venda;
      new.custo := new.custo - n.custo;
    end if;
  end loop;
  return new;
end $$;

-- upsert: o gatilho mexe na linha proposta (o "excluded"), uma vez só; tele-entrega e e-commerce propõem venda 0 e passam direto
create function private.nota_ignorada_vendedor_dia() returns trigger language plpgsql security definer set search_path = '' as $$
declare n private.vendas_notas_ignoradas;
begin
  for n in select * from private.vendas_notas_ignoradas x where x.ativo and x.branch_id = new.branch_id and x.data = new.data and x.vendedor_codigo = new.vendedor_codigo loop
    if new.venda >= n.venda and new.atendimentos >= 1 then
      new.atendimentos := new.atendimentos - 1;
      new.venda := new.venda - n.venda;
      new.custo := new.custo - n.custo;
      if new.atendimentos = 0 and new.venda = 0 and coalesce(new.tele_venda, 0) = 0 and coalesce(new.tele_atendimentos, 0) = 0 and coalesce(new.ecom_venda, 0) = 0 then
        return null;
      end if;
    end if;
  end loop;
  return new;
end $$;

create function private.nota_ignorada_grupo_mes() returns trigger language plpgsql security definer set search_path = '' as $$
declare n private.vendas_notas_ignoradas;
begin
  for n in select * from private.vendas_notas_ignoradas x
            where x.ativo and x.branch_id = new.branch_id and date_trunc('month', x.data)::date = new.mes and x.data <= new.lido_ate
              and x.vendedor_codigo = new.vendedor_codigo and x.grupo_codigo = new.grupo_codigo loop
    if new.venda >= n.venda and new.quantidade >= n.unidades then
      new.quantidade := new.quantidade - n.unidades;
      new.desconto := new.desconto - n.desconto;
      new.custo := new.custo - n.custo;
      new.venda := new.venda - n.venda;
      if new.quantidade = 0 and new.venda = 0 then return null; end if;
    end if;
  end loop;
  return new;
end $$;

create function private.nota_ignorada_hora_dia() returns trigger language plpgsql security definer set search_path = '' as $$
declare n private.vendas_notas_ignoradas;
begin
  for n in select * from private.vendas_notas_ignoradas x where x.ativo and x.branch_id = new.branch_id and x.data = new.data and x.hora = new.hora loop
    if new.valor >= n.venda and new.vendas >= 1 then
      new.vendas := new.vendas - 1;
      new.produtos := new.produtos - n.unidades;
      new.valor := new.valor - n.venda;
    end if;
  end loop;
  return new;
end $$;

create function private.nota_ignorada_click_dia() returns trigger language plpgsql security definer set search_path = '' as $$
declare n private.vendas_notas_ignoradas;
begin
  for n in select * from private.vendas_notas_ignoradas x where x.ativo and x.branch_id = new.branch_id and x.data = new.data loop
    if new.venda >= n.venda and new.clientes >= 1 then
      new.clientes := new.clientes - 1;
      new.itens := new.itens - n.unidades;
      new.desconto := new.desconto - n.desconto;
      new.margem := new.margem - (n.venda - n.custo_click);
      new.venda := new.venda - n.venda;
    end if;
  end loop;
  return new;
end $$;

create function private.nota_ignorada_click_linha() returns trigger language plpgsql security definer set search_path = '' as $$
declare n private.vendas_notas_ignoradas;
begin
  for n in select * from private.vendas_notas_ignoradas x
            where x.ativo and x.branch_id = new.branch_id and date_trunc('month', x.data)::date = new.mes and x.linha_click = new.linha loop
    if new.venda >= n.venda and new.itens >= n.unidades then
      new.itens := new.itens - n.unidades;
      new.desconto := new.desconto - n.desconto;
      new.margem := new.margem - (n.venda - n.custo_click);
      new.venda := new.venda - n.venda;
    end if;
  end loop;
  return new;
end $$;

-- a filial 0 é a rede inteira
create function private.nota_ignorada_click_produto() returns trigger language plpgsql security definer set search_path = '' as $$
declare n private.vendas_notas_ignoradas; p jsonb;
begin
  for n in select x.* from private.vendas_notas_ignoradas x
             join public.branches b on b.id = x.branch_id
            where x.ativo and date_trunc('month', x.data)::date = new.mes and new.filial in (0, substr(b.codigo, 2)::integer) loop
    p := n.produtos -> new.cdprod;
    if p is not null and new.itens >= (p ->> 'q')::numeric and new.venda >= (p ->> 'v')::numeric - 1 then
      new.itens := new.itens - (p ->> 'q')::numeric;
      new.margem := new.margem - ((p ->> 'v')::numeric - (p ->> 'c')::numeric);
      new.venda := new.venda - (p ->> 'v')::numeric;
      if new.itens = 0 and abs(new.venda) < 1 then return null; end if;
    end if;
  end loop;
  return new;
end $$;

-- os itens vêm de um join com crm_vendas: sem a venda, também não entram
create function private.nota_ignorada_crm_venda() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.vendas_notas_ignoradas x where x.ativo and x.cod_venda = new.cod_venda) then return null; end if;
  return new;
end $$;

create function private.nota_ignorada_crm_dia() returns trigger language plpgsql security definer set search_path = '' as $$
declare n private.vendas_notas_ignoradas;
begin
  for n in select * from private.vendas_notas_ignoradas x where x.ativo and x.data = new.data and x.cod_univend = new.cod_univend and x.vendedor_bunker = new.vendedor_bunker loop
    if new.valor_vendas >= n.venda_crm and new.qtd_vendas >= 1 then
      new.qtd_vendas := new.qtd_vendas - 1;
      new.qtd_avulsas := greatest(new.qtd_avulsas - 1, 0);
      new.valor_vendas := new.valor_vendas - n.venda_crm;
      if new.qtd_vendas = 0 then return null; end if;
    end if;
  end loop;
  return new;
end $$;

-- receita e custo do mês fechado (robô do Trier → DRE); só o que vem do Trier é ajustado
create function private.nota_ignorada_dre() returns trigger language plpgsql security definer set search_path = '' as $$
declare n private.vendas_notas_ignoradas;
begin
  if tg_table_name = 'dre_contabil' then
    if new.origem is distinct from 'trier' then return new; end if;
    -- dre_voltar_ao_trier copia o valor de dre_trier_valores, que já está descontado
    if exists (select 1 from public.dre_trier_valores t
                where t.empresa = new.empresa and t.competencia = new.competencia and t.branch_id = new.branch_id and t.linha = new.linha and t.valor = new.valor) then
      return new;
    end if;
  end if;
  for n in select * from private.vendas_notas_ignoradas x where x.ativo and x.branch_id = new.branch_id and date_trunc('month', x.data)::date = new.competencia loop
    if new.linha = 'vendas' and new.valor >= n.venda then
      new.valor := new.valor - n.venda;
    elsif new.linha = 'custo_mercadoria' and new.valor <= -n.custo then
      new.valor := new.valor + n.custo;
    end if;
  end loop;
  return new;
end $$;

create trigger nota_ignorada before insert on public.dre_contabil for each row execute function private.nota_ignorada_dre();
create trigger nota_ignorada before insert on public.dre_trier_valores for each row execute function private.nota_ignorada_dre();
create trigger nota_ignorada before insert on public.vendas_filial_dia for each row execute function private.nota_ignorada_filial_dia();
create trigger nota_ignorada before insert on public.vendas_grupo_dia for each row execute function private.nota_ignorada_grupo_dia();
create trigger nota_ignorada before insert on public.vendas_vendedor_dia for each row execute function private.nota_ignorada_vendedor_dia();
create trigger nota_ignorada before insert on public.vendas_vendedor_grupo_mes for each row execute function private.nota_ignorada_grupo_mes();
create trigger nota_ignorada before insert on public.vendas_hora_dia for each row execute function private.nota_ignorada_hora_dia();
create trigger nota_ignorada before insert on public.click_vendas_dia for each row execute function private.nota_ignorada_click_dia();
create trigger nota_ignorada before insert on public.click_linhas_mes for each row execute function private.nota_ignorada_click_linha();
create trigger nota_ignorada before insert on public.click_produtos_mes for each row execute function private.nota_ignorada_click_produto();
create trigger nota_ignorada before insert on public.crm_vendas for each row execute function private.nota_ignorada_crm_venda();
create trigger nota_ignorada before insert on public.crm_fidelizacao_dia for each row execute function private.nota_ignorada_crm_dia();

-- O que já está gravado: guarda, apaga e reinsere (os gatilhos descontam) ------------------------------------------------

do $$
declare
  n private.vendas_notas_ignoradas;
  r record;
  cols text;
begin
  select * into n from private.vendas_notas_ignoradas where cod_venda = 5086463;
  if not found then
    return; -- banco sem a nota (testes, ambiente novo): ficam só as tabelas e os gatilhos
  end if;
  if (select d.venda from public.vendas_vendedor_dia d where d.branch_id = n.branch_id and d.data = n.data and d.vendedor_codigo = n.vendedor_codigo) is distinct from n.venda then
    raise exception 'A nota não está como esperado; nada foi alterado.';
  end if;

  for r in
    select * from (values
      ('vendas_filial_dia', format('branch_id = %L and data = %L', n.branch_id, n.data)),
      ('vendas_grupo_dia', format('branch_id = %L and data = %L and grupo_codigo = %s', n.branch_id, n.data, n.grupo_codigo)),
      ('vendas_vendedor_dia', format('branch_id = %L and data = %L and vendedor_codigo = %s', n.branch_id, n.data, n.vendedor_codigo)),
      ('vendas_vendedor_grupo_mes', format('branch_id = %L and mes = %L and vendedor_codigo = %s and grupo_codigo = %s', n.branch_id, date_trunc('month', n.data)::date, n.vendedor_codigo, n.grupo_codigo)),
      ('vendas_hora_dia', format('branch_id = %L and data = %L and hora = %s', n.branch_id, n.data, n.hora)),
      ('click_vendas_dia', format('branch_id = %L and data = %L', n.branch_id, n.data)),
      ('click_linhas_mes', format('branch_id = %L and mes = %L and linha = %L', n.branch_id, date_trunc('month', n.data)::date, n.linha_click)),
      ('click_produtos_mes', format('mes = %L and filial in (0, 9) and cdprod in (select jsonb_object_keys(%L::jsonb))', date_trunc('month', n.data)::date, n.produtos)),
      ('crm_fidelizacao_dia', format('data = %L and cod_univend = %s and vendedor_bunker = %s', n.data, n.cod_univend, n.vendedor_bunker))
    ) as t(tabela, filtro)
  loop
    execute format('insert into private.vendas_notas_ignoradas_bkp (cod_venda, tabela, linha) select %s, %L, to_jsonb(x) from public.%I x where %s', n.cod_venda, r.tabela, r.tabela, r.filtro);
    execute format('create temporary table nota_linhas on commit drop as select * from public.%I where %s', r.tabela, r.filtro);
    execute format('delete from public.%I where %s', r.tabela, r.filtro);
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
      from information_schema.columns where table_schema = 'public' and table_name = r.tabela and is_generated = 'NEVER';
    execute format('insert into public.%I (%s) select %s from nota_linhas', r.tabela, cols, cols);
    drop table nota_linhas;
  end loop;

  insert into private.vendas_notas_ignoradas_bkp (cod_venda, tabela, linha) select n.cod_venda, 'crm_vendas', to_jsonb(x) from public.crm_vendas x where x.cod_venda = n.cod_venda;
  insert into private.vendas_notas_ignoradas_bkp (cod_venda, tabela, linha) select n.cod_venda, 'crm_venda_itens', to_jsonb(x) from public.crm_venda_itens x where x.cod_venda = n.cod_venda;
  delete from public.crm_vendas where cod_venda = n.cod_venda; -- os itens saem em cascata
end $$;
