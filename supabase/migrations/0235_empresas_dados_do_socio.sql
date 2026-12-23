-- 0235 — Nome e CPF do sócio (organizations.socio_nome e socio_cpf, 0114) só para Administrador e RH, como a assinatura dele
-- (0115). A tabela é lida por qualquer login, porque as telas precisam do nome da empresa; as duas colunas saem dessa leitura
-- e passam a vir pela função abaixo.
-- Nenhum dado é alterado nem movido. PUBLICAR O CÓDIGO ANTES: "select *" em organizations deixa de funcionar para quem está
-- logado (o portal já pede as colunas pelo nome). Coluna nova em organizations precisa de grant select para authenticated.
-- Desfazer: grant select on public.organizations to authenticated; drop function public.rh_socio_da_empresa(uuid);

revoke select on public.organizations from anon, authenticated;
do $$
declare
  v_colunas text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_colunas
    from information_schema.columns
   where table_schema = 'public' and table_name = 'organizations' and column_name not in ('socio_nome', 'socio_cpf');
  execute format('grant select (%s) on public.organizations to authenticated', v_colunas);
end $$;
comment on column public.organizations.socio_nome is 'Só Administrador e RH, por rh_socio_da_empresa (0235).';
comment on column public.organizations.socio_cpf is 'Só Administrador e RH, por rh_socio_da_empresa (0235).';

create or replace function public.rh_socio_da_empresa(p_empresa uuid) returns table (nome text, cpf text)
language sql stable security definer set search_path = '' as $$
  select o.socio_nome, o.socio_cpf
    from public.organizations o
   where o.id = p_empresa and ((select private.sou_admin()) or (select private.tem_papel('rh')))
$$;
revoke all on function public.rh_socio_da_empresa(uuid) from public, anon;
grant execute on function public.rh_socio_da_empresa(uuid) to authenticated;
