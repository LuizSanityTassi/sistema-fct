-- Compras: a tela Pedidos × notas estourava o limite de 8 s do banco (22/12/2026), para qualquer cargo.
-- Causa: o banco planeja a consulta pelas estatísticas de cmp_pedidos, que demoram dias para conhecer as datas novas. Para
-- os últimos dias (justo o filtro padrão) ele calculava "1 item" e refazia a soma das notas uma vez para CADA item: com
-- 6.646 itens, 6.646 vezes. O tempo crescia com o quadrado da quantidade, e ia e voltava conforme a estatística.
-- Agora a função:
--   1. separa antes os pré-pedidos e as notas do período: com as listas prontas o banco sabe o tamanho de verdade;
--   2. soma as notas de cada item numa passada só (não junta mais os itens com eles mesmos);
--   3. busca o último preço pago primeiro nas notas dos últimos 15 dias, lidas de uma vez, e só vai ao histórico todo do
--      produto que não está nelas: assim o tempo não cresce com os meses de notas guardadas. O desempate ficou fixo (no
--      último dia pode haver preços diferentes), na mesma ordem que valia na prática.
-- Mesmas colunas, mesmos números e o mesmo acesso (RLS de quem chama). Só troca a função; nenhum dado muda.
create or replace function public.cmp_cruzamento(
  p_de date,
  p_ate date,
  p_janela integer default 7,
  p_filial text default null,
  p_laboratorio text default null,
  p_pedido uuid default null
)
returns table (
  item_id bigint, pedido_id uuid, numero bigint, filial_codigo text, laboratorio text, data_pedido date,
  produto_codigo integer, produto text, barras text, pedido numeric, recebido numeric, excedente numeric,
  ultima_entrada date, notas text, prazo date,
  preco numeric, preco_referencia boolean, valor_recebido numeric, valor_faltando numeric, valor_excedente numeric
)
language plpgsql
stable
security invoker
set search_path = public
as $fn$
declare
  v_pedidos uuid[];  -- a fila: pré-pedidos do período, com a folga do prazo antes e depois
  v_notas uuid[];    -- notas que podem ter atendido essa fila (transferências entre lojas ficam de fora)
  v_recentes uuid[]; -- notas dos últimos dias, de todas as filiais: têm o último preço de quase todo produto
begin
  v_pedidos := array(
    select p.id
      from public.cmp_pedidos p
     where p.data_pedido between p_de - p_janela and p_ate + p_janela
       and (p_filial is null or p.filial_codigo = p_filial)
  );
  v_notas := array(
    select n.id
      from public.cmp_notas n
     where n.data_entrada between p_de - p_janela and p_ate + p_janela
       and (p_filial is null or n.filial_codigo = p_filial)
       and not n.transferencia
  );
  v_recentes := array(
    select n.id
      from public.cmp_notas n
     where n.data_entrada >= current_date - 15
       and not n.transferencia
  );

  -- EXECUTE: planeja com os valores de cada chamada (e o tamanho das listas), nunca com um plano genérico
  return query execute $q$
  with cadeia as (
    select i.id as item_id, p.id as pedido_id, p.numero, p.filial_codigo, p.laboratorio, p.data_pedido,
           i.produto_codigo, i.produto, i.barras, i.quantidade as q,
           coalesce(sum(i.quantidade) over w, 0) - i.quantidade as antes,
           coalesce(sum(i.quantidade) over w, 0) as ate_aqui,
           lead(p.data_pedido) over w as proximo,
           first_value(p.data_pedido) over w as primeiro,
           p.data_pedido between $1 and $2
             and ($4::text is null or p.laboratorio = $4)
             and ($5::uuid is null or p.id = $5) as no_alvo
      from public.cmp_pedidos p
      join public.cmp_pedido_itens i on i.pedido_id = p.id
     where p.id = any ($6)
    window w as (partition by p.filial_codigo, i.produto_codigo order by p.data_pedido, p.numero, i.id)
  ),
  receb as (
    select a.item_id, a.pedido_id, a.numero, a.filial_codigo, a.laboratorio, a.data_pedido,
           a.produto_codigo, a.produto, a.barras, a.q, a.antes, a.ate_aqui, a.proximo,
           coalesce(sum(x.quantidade), 0) as r,
           sum(x.valor_total) filter (where x.quantidade > 0 and x.valor_total is not null) / nullif(sum(x.quantidade) filter (where x.quantidade > 0 and x.valor_total is not null), 0) as preco_notas,
           max(x.data_entrada) filter (where x.data_entrada >= a.data_pedido) as ultima,
           string_agg(distinct x.rotulo, ' · ') filter (where x.data_entrada >= a.data_pedido) as notas
      from cadeia a
      left join lateral (
        select ni.quantidade, ni.valor_total, n.data_entrada, 'NF ' || n.numero || ' ' || coalesce(n.fornecedor_nome, '') as rotulo
          from public.cmp_nota_itens ni
          join public.cmp_notas n on n.id = ni.nota_id
         where n.id = any ($7)
           and ni.produto_codigo = a.produto_codigo
           and n.filial_codigo = a.filial_codigo
           and n.data_entrada between a.primeiro and a.data_pedido + $3
      ) x on true
     where a.no_alvo
     group by a.item_id, a.pedido_id, a.numero, a.filial_codigo, a.laboratorio, a.data_pedido,
              a.produto_codigo, a.produto, a.barras, a.q, a.antes, a.ate_aqui, a.proximo
  ),
  -- referência: o último preço pago pelo produto (qualquer filial, fora transferências)...
  recentes as (
    select distinct on (ni.produto_codigo) ni.produto_codigo, ni.valor_total / ni.quantidade as preco
      from public.cmp_nota_itens ni
      join public.cmp_notas n on n.id = ni.nota_id
     where n.id = any ($8) and ni.quantidade > 0 and ni.valor_total is not null
     order by ni.produto_codigo, n.data_entrada desc, ni.nota_id, ni.id
  ),
  calc as (
    select r.*,
           greatest(0, least(r.q, r.r - r.antes)) as rec,
           case when r.proximo is null then greatest(0, r.r - r.ate_aqui) else 0 end as exc,
           coalesce(r.preco_notas, u.preco, ref.preco) as preco,
           r.preco_notas is null and coalesce(u.preco, ref.preco) is not null as referencia
      from receb r
      left join recentes u on r.preco_notas is null and u.produto_codigo = r.produto_codigo
      -- ...e, se o produto não está nas notas recentes, no histórico todo
      left join lateral (
        select ni.valor_total / ni.quantidade as preco
          from public.cmp_nota_itens ni
          join public.cmp_notas n on n.id = ni.nota_id
         where r.preco_notas is null and u.produto_codigo is null
           and ni.produto_codigo = r.produto_codigo and ni.quantidade > 0 and ni.valor_total is not null and not n.transferencia
         order by n.data_entrada desc nulls last, ni.nota_id, ni.id
         limit 1
      ) ref on true
  )
  select c.item_id, c.pedido_id, c.numero, c.filial_codigo, c.laboratorio, c.data_pedido,
         c.produto_codigo, c.produto, c.barras, c.q, c.rec, c.exc, c.ultima, c.notas, c.data_pedido + $3,
         round(c.preco, 4), c.referencia,
         round(c.rec * c.preco, 2), round(greatest(0, c.q - c.rec) * c.preco, 2), round(c.exc * c.preco, 2)
    from calc c
  $q$ using p_de, p_ate, p_janela, p_laboratorio, p_pedido, v_pedidos, v_notas, v_recentes;
end;
$fn$;
revoke all on function public.cmp_cruzamento(date, date, integer, text, text, uuid) from public, anon;
grant execute on function public.cmp_cruzamento(date, date, integer, text, text, uuid) to authenticated;
