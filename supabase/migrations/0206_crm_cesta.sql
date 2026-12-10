-- Cesta e recompra pelo Bunker (pedido do Luiz, 10/12/2026): além do resumo por loja × vendedor, a mesma busca na API
-- ConsultaVendasLote passa a gravar cada venda e os itens dela, para os relatórios "o que vai junto" e "quanto tempo o
-- cliente fica sem voltar". Base das etapas 3 e 4 (telas Cesta e Recompra).
--
-- Cliente: NUNCA CPF, nome, telefone, e-mail ou nascimento. Só um código embaralhado (HMAC-SHA256 do COD_CLIENTE do
-- Bunker com uma chave que fica no Vault e nunca sai do banco): dá para ver que é o mesmo cliente voltando, não quem é.
-- O código do cliente chega ao banco só na chamada de gravação e não é guardado.
--
-- Desligado por padrão: sistema_config 'crm_cesta' = {"ligado": false}. Ligar só depois do ok da LGPD da empresa.
-- Leitura igual ao CRM (admin, financeiro, coordenador; gerente só das filiais dele). Gravação só pela função
-- crm_cesta_gravar (robô do Bunker = service_role, ou admin/financeiro pelo botão "Buscar do Bunker").

-- chave do embaralhamento do cliente (gerada aqui, nunca mostrada)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'crm_cliente_chave') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'crm_cliente_chave', 'Chave que embaralha o código do cliente do Bunker (cesta/recompra)');
  end if;
end;
$$;

insert into public.sistema_config (chave, valor) values ('crm_cesta', '{"ligado": false}'::jsonb)
on conflict (chave) do nothing;

-- produtos como o Bunker manda (um por COD_PRODUTO; a última descrição vista vale)
create table if not exists public.crm_produtos (
  cod_produto   bigint primary key,                                          -- id do produto no Bunker
  cod_externo   text check (char_length(cod_externo) <= 40),                 -- código do produto no ERP (Trier)
  ean           text check (char_length(ean) <= 20),
  descricao     text check (char_length(descricao) <= 300),
  categoria     text check (char_length(categoria) <= 120),                  -- DES_CATEGOR
  subcategoria  text check (char_length(subcategoria) <= 120),               -- DES_SUBCATE
  grupo         text check (char_length(grupo) <= 120),                      -- des_parametro1
  curva         text check (char_length(curva) <= 120),                      -- des_parametro2 ("CURVA A GENERICOS")
  laboratorio   text check (char_length(laboratorio) <= 120),                -- des_parametro5
  atualizado_em timestamptz not null default now()
);
create index if not exists crm_produtos_externo_idx on public.crm_produtos (cod_externo);
create index if not exists crm_produtos_categoria_idx on public.crm_produtos (categoria, subcategoria);

-- uma linha por venda do Bunker
create table if not exists public.crm_vendas (
  cod_venda       bigint primary key,                                        -- COD_VENDA (id da venda no Bunker)
  data            date not null,                                             -- dia buscado na API
  data_hora       timestamp,                                                 -- DAT_CADASTR_WS (hora de Brasília)
  cod_univend     integer not null,
  filial_codigo   text not null check (char_length(filial_codigo) <= 20),
  branch_id       uuid references public.branches (id),
  vendedor_bunker integer not null default 0,
  cod_cupom       bigint,
  venda_pdv       text check (char_length(venda_pdv) <= 60),                -- COD_VENDAPDV ("2-15564-232231")
  fidelizada      boolean not null,                                          -- COD_AVULSO = 2
  cliente         bytea,                                                     -- HMAC do COD_CLIENTE (só fidelizada)
  val_produtos    numeric(14, 2) not null default 0,                         -- VAL_TOTPRODU (antes do desconto)
  val_desconto    numeric(14, 2) not null default 0,
  val_venda       numeric(14, 2) not null default 0,                         -- VAL_TOTVENDA
  val_resgate     numeric(14, 2) not null default 0,
  val_credito     numeric(14, 2) not null default 0
);
create index if not exists crm_vendas_data_idx on public.crm_vendas (data);
create index if not exists crm_vendas_branch_idx on public.crm_vendas (branch_id, data);
create index if not exists crm_vendas_cliente_idx on public.crm_vendas (cliente, data) where cliente is not null;

-- itens de cada venda (data e cliente repetidos aqui para as buscas por produto não precisarem ler a venda)
create table if not exists public.crm_venda_itens (
  cod_venda    bigint not null references public.crm_vendas (cod_venda) on delete cascade,
  seq          smallint not null,
  data         date not null,
  cliente      bytea,
  branch_id    uuid,
  cod_produto  bigint not null,
  quantidade   numeric(12, 3) not null default 0,
  val_unitario numeric(14, 2) not null default 0,                            -- preço cheio da unidade
  val_desconto numeric(14, 2) not null default 0,                            -- desconto por unidade
  val_liquido  numeric(14, 2) not null default 0,                            -- preço pago por unidade
  val_total    numeric(14, 2) not null default 0,                            -- VAL_TOTITEM (pago no item todo)
  primary key (cod_venda, seq)
);
create index if not exists crm_venda_itens_produto_idx on public.crm_venda_itens (cod_produto, data);
create index if not exists crm_venda_itens_data_idx on public.crm_venda_itens (data);
create index if not exists crm_venda_itens_cliente_idx on public.crm_venda_itens (cliente, data) where cliente is not null;

alter table public.crm_produtos enable row level security;
alter table public.crm_vendas enable row level security;
alter table public.crm_venda_itens enable row level security;

drop policy if exists crm_prod_sel on public.crm_produtos;
create policy crm_prod_sel on public.crm_produtos for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'coordenador', 'gerente')));
drop policy if exists crm_vendas_sel on public.crm_vendas;
create policy crm_vendas_sel on public.crm_vendas for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'coordenador'))
         or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[])));
drop policy if exists crm_itens_sel on public.crm_venda_itens;
create policy crm_itens_sel on public.crm_venda_itens for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'coordenador'))
         or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[])));

revoke all on public.crm_produtos, public.crm_vendas, public.crm_venda_itens from anon, authenticated;
grant select on public.crm_produtos, public.crm_vendas, public.crm_venda_itens to authenticated;

-- a gravação da cesta está ligada? (o robô pergunta antes de montar os itens)
create or replace function public.crm_cesta_ligada()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select (valor ->> 'ligado')::boolean from public.sistema_config where chave = 'crm_cesta'), false)
$$;
revoke all on function public.crm_cesta_ligada() from public, anon;
grant execute on function public.crm_cesta_ligada() to authenticated, service_role;

-- Grava um lote de vendas de um dia. p_inicio = true no primeiro lote: apaga o dia antes (o dia é sempre refeito
-- inteiro, como o resumo). Cada venda: {cod_venda, data_hora, cod_univend, filial_codigo, vendedor_bunker, cod_cupom,
-- venda_pdv, fidelizada, cod_cliente, val_produtos, val_desconto, val_venda, val_resgate, val_credito,
-- itens: [{cod_produto, quantidade, val_unitario, val_desconto, val_liquido, val_total}]}. p_produtos: os produtos dos
-- itens do lote ({cod_produto, cod_externo, ean, descricao, categoria, subcategoria, grupo, curva, laboratorio}).
create or replace function public.crm_cesta_gravar(p_dia date, p_inicio boolean, p_vendas jsonb, p_produtos jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_chave bytea;
  v_vendas integer;
  v_itens integer;
begin
  if not ((select auth.role()) = 'service_role' or (select private.sou_admin()) or (select private.tem_papel('financeiro'))) then
    raise exception 'Sem permissão para gravar a cesta do CRM.';
  end if;
  if not public.crm_cesta_ligada() then
    return jsonb_build_object('gravado', false, 'motivo', 'desligado');
  end if;
  if p_dia is null or jsonb_typeof(p_vendas) <> 'array' then
    raise exception 'Lote inválido.';
  end if;
  select decode(decrypted_secret, 'hex') into v_chave from vault.decrypted_secrets where name = 'crm_cliente_chave';
  if v_chave is null then
    raise exception 'Chave do cliente (crm_cliente_chave) não existe no Vault.';
  end if;

  if p_inicio then
    delete from public.crm_vendas where data = p_dia; -- itens saem junto (cascade)
  end if;

  if jsonb_typeof(p_produtos) = 'array' then
    insert into public.crm_produtos as p (cod_produto, cod_externo, ean, descricao, categoria, subcategoria, grupo, curva, laboratorio, atualizado_em)
    select distinct on (r.cod_produto) r.cod_produto, left(nullif(r.cod_externo, ''), 40), left(nullif(r.ean, ''), 20), left(r.descricao, 300),
           left(r.categoria, 120), left(r.subcategoria, 120), left(r.grupo, 120), left(r.curva, 120), left(r.laboratorio, 120), now()
      from jsonb_to_recordset(p_produtos) as r(cod_produto bigint, cod_externo text, ean text, descricao text, categoria text,
                                               subcategoria text, grupo text, curva text, laboratorio text)
     where r.cod_produto is not null
     order by r.cod_produto
    on conflict (cod_produto) do update set
      cod_externo = coalesce(excluded.cod_externo, p.cod_externo), ean = coalesce(excluded.ean, p.ean),
      descricao = coalesce(excluded.descricao, p.descricao), categoria = coalesce(excluded.categoria, p.categoria),
      subcategoria = coalesce(excluded.subcategoria, p.subcategoria), grupo = coalesce(excluded.grupo, p.grupo),
      curva = coalesce(excluded.curva, p.curva), laboratorio = coalesce(excluded.laboratorio, p.laboratorio),
      atualizado_em = now();
  end if;

  create temporary table if not exists crm_cesta_lote (
    cod_venda bigint, data_hora timestamp, cod_univend integer, filial_codigo text, vendedor_bunker integer, cod_cupom bigint,
    venda_pdv text, fidelizada boolean, cliente bytea, val_produtos numeric, val_desconto numeric, val_venda numeric,
    val_resgate numeric, val_credito numeric, itens jsonb
  ) on commit drop;
  truncate crm_cesta_lote;
  insert into crm_cesta_lote
  select r.cod_venda, r.data_hora, r.cod_univend, r.filial_codigo, coalesce(r.vendedor_bunker, 0), r.cod_cupom, left(r.venda_pdv, 60),
         coalesce(r.fidelizada, false),
         case when r.fidelizada and coalesce(r.cod_cliente, 0) > 0 then extensions.hmac(r.cod_cliente::text::bytea, v_chave, 'sha256') end,
         coalesce(r.val_produtos, 0), coalesce(r.val_desconto, 0), coalesce(r.val_venda, 0), coalesce(r.val_resgate, 0),
         coalesce(r.val_credito, 0), coalesce(r.itens, '[]'::jsonb)
    from jsonb_to_recordset(p_vendas) as r(
           cod_venda bigint, data_hora timestamp, cod_univend integer, filial_codigo text, vendedor_bunker integer, cod_cupom bigint,
           venda_pdv text, fidelizada boolean, cod_cliente bigint, val_produtos numeric, val_desconto numeric, val_venda numeric,
           val_resgate numeric, val_credito numeric, itens jsonb)
   where r.cod_venda is not null;

  insert into public.crm_vendas (cod_venda, data, data_hora, cod_univend, filial_codigo, branch_id, vendedor_bunker, cod_cupom, venda_pdv,
                                 fidelizada, cliente, val_produtos, val_desconto, val_venda, val_resgate, val_credito)
  select l.cod_venda, p_dia, l.data_hora, l.cod_univend, l.filial_codigo, b.id, l.vendedor_bunker, l.cod_cupom, l.venda_pdv,
         l.fidelizada, l.cliente, l.val_produtos, l.val_desconto, l.val_venda, l.val_resgate, l.val_credito
    from crm_cesta_lote l
    left join public.branches b on upper(b.codigo) = upper(l.filial_codigo)
  on conflict (cod_venda) do nothing;
  get diagnostics v_vendas = row_count;

  insert into public.crm_venda_itens (cod_venda, seq, data, cliente, branch_id, cod_produto, quantidade, val_unitario, val_desconto, val_liquido, val_total)
  select v.cod_venda, i.ord, v.data, v.cliente, v.branch_id, i.cod_produto, coalesce(i.quantidade, 0), coalesce(i.val_unitario, 0),
         coalesce(i.val_desconto, 0), coalesce(i.val_liquido, 0), coalesce(i.val_total, 0)
    from crm_cesta_lote l
    join public.crm_vendas v on v.cod_venda = l.cod_venda and v.data = p_dia
    cross join lateral (
      select (x.ord)::smallint as ord, (x.it ->> 'cod_produto')::bigint as cod_produto, (x.it ->> 'quantidade')::numeric as quantidade,
             (x.it ->> 'val_unitario')::numeric as val_unitario, (x.it ->> 'val_desconto')::numeric as val_desconto,
             (x.it ->> 'val_liquido')::numeric as val_liquido, (x.it ->> 'val_total')::numeric as val_total
        from jsonb_array_elements(l.itens) with ordinality as x(it, ord)
    ) i
   where i.cod_produto is not null
  on conflict (cod_venda, seq) do nothing;
  get diagnostics v_itens = row_count;

  return jsonb_build_object('gravado', true, 'vendas', v_vendas, 'itens', v_itens);
end;
$fn$;
revoke all on function public.crm_cesta_gravar(date, boolean, jsonb, jsonb) from public, anon;
grant execute on function public.crm_cesta_gravar(date, boolean, jsonb, jsonb) to authenticated, service_role;
