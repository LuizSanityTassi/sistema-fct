-- Criador de cartazes: escolher os produtos por laboratório (fabricante do Click, casado pelo EAN com a base de preços).
-- Mesmo controle de acesso de cartaz_buscar_precos (0194). Só leitura.

create or replace function public.cartaz_laboratorios()
returns table (laboratorio text, produtos bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select cp.fabricante, count(distinct p.codigo)
    from public.aud_precos p
    join public.click_produtos cp on cp.ean = p.ean
   where cp.fabricante is not null and btrim(cp.fabricante) <> ''
     and ((select private.sou_admin()) or (select private.tem_papel('marketing', 'gerente', 'coordenador', 'financeiro')))
   group by cp.fabricante
   order by cp.fabricante;
$$;

revoke all on function public.cartaz_laboratorios() from public, anon;
grant execute on function public.cartaz_laboratorios() to authenticated;

create or replace function public.cartaz_produtos_do_laboratorio(p_laboratorio text)
returns table (codigo text, descricao text, preco numeric, ean text, linha text, fabricante text, atualizado_em timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select private.sou_admin()) or (select private.tem_papel('marketing', 'gerente', 'coordenador', 'financeiro'))) then
    raise exception 'sem acesso aos preços' using errcode = '42501';
  end if;
  if btrim(coalesce(p_laboratorio, '')) = '' then
    return;
  end if;
  return query
  select distinct on (p.codigo) p.codigo, p.descricao, p.preco, p.ean, cp.linha, cp.fabricante, p.atualizado_em
    from public.aud_precos p
    join public.click_produtos cp on cp.ean = p.ean
   where cp.fabricante = p_laboratorio
   order by p.codigo, p.descricao
   limit 200;
end;
$$;

revoke all on function public.cartaz_produtos_do_laboratorio(text) from public, anon;
grant execute on function public.cartaz_produtos_do_laboratorio(text) to authenticated;
