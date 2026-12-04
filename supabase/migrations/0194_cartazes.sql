-- Criador de cartazes e etiquetas (item 5 de "faz os 6 em ordem", ideia da NGV, 04/12/2026).
-- Lê a base de preços da auditoria de precificação (aud_precos, carregada da planilha do Trier) para quem faz cartaz:
-- marketing, gerente e coordenador (além de admin e financeiro, que já leem a tabela). A tabela continua fechada;
-- a função devolve no máximo 30 produtos por busca. A linha do produto vem do Click (pelo EAN), quando tem.

create or replace function public.cartaz_buscar_precos(p_termo text)
returns table (codigo text, descricao text, preco numeric, ean text, linha text, fabricante text, atualizado_em timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t text := btrim(coalesce(p_termo, ''));
  so_digitos text := regexp_replace(t, '\D', '', 'g');
begin
  if not ((select private.sou_admin()) or (select private.tem_papel('marketing', 'gerente', 'coordenador', 'financeiro'))) then
    raise exception 'sem acesso aos preços' using errcode = '42501';
  end if;
  if char_length(t) < 2 then
    return;
  end if;
  return query
  with achados as (
    -- código reduzido (sem zeros à esquerda) ou EAN exatos primeiro; depois a descrição
    select p.codigo, p.descricao, p.preco, p.ean, p.atualizado_em, 0 as ordem
      from public.aud_precos p
     where so_digitos <> '' and t ~ '^[0-9]+$'
       and (p.codigo = regexp_replace(t, '^0+(?=\d)', '') or p.ean = t or p.ean = ltrim(t, '0'))
    union all
    select p.codigo, p.descricao, p.preco, p.ean, p.atualizado_em, 1
      from public.aud_precos p
     where t !~ '^[0-9]+$'
       and p.descricao ilike '%' || replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  )
  select a.codigo, a.descricao, a.preco, a.ean, c.linha, c.fabricante, a.atualizado_em
    from (select distinct on (a0.codigo) a0.* from achados a0 order by a0.codigo, a0.ordem) a
    left join lateral (
      select cp.linha, cp.fabricante from public.click_produtos cp where a.ean is not null and cp.ean = a.ean limit 1
    ) c on true
   order by a.ordem, a.descricao
   limit 30;
end;
$$;

revoke all on function public.cartaz_buscar_precos(text) from public, anon;
grant execute on function public.cartaz_buscar_precos(text) to authenticated;

-- quantos produtos tem a base e de quando é (para a tela avisar quando está vazia ou velha)
create or replace function public.cartaz_base_precos()
returns table (produtos bigint, atualizado_em timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*), max(p.atualizado_em)
    from public.aud_precos p
   where (select private.sou_admin()) or (select private.tem_papel('marketing', 'gerente', 'coordenador', 'financeiro'));
$$;

revoke all on function public.cartaz_base_precos() from public, anon;
grant execute on function public.cartaz_base_precos() to authenticated;
