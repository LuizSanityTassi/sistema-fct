-- 0232 — Interruptores de recursos: o que depende de uma decisão da empresa entra desligado e é ligado em Administração →
-- Recursos, sem publicar o sistema de novo. Mesmo formato dos interruptores que já existem em sistema_config
-- (caixa_quebra_folha, crm_cesta): uma chave por recurso, valor {"ligado": true|false}. A chave começa com "recurso_".
-- Só o administrador liga e desliga (scfg_ins e scfg_upd, 0130). Nada muda até alguém ligar um recurso.
-- Desfazer: drop function public.recursos_ligados(); drop function private.recurso_ligado(text);

create or replace function private.recurso_ligado(p_recurso text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (c.valor ->> 'ligado')::boolean from public.sistema_config c where c.chave = 'recurso_' || p_recurso), false)
$$;
comment on function private.recurso_ligado(text) is 'Recurso ligado em Administração → Recursos? Sem a chave, está desligado.';
revoke all on function private.recurso_ligado(text) from public, anon;
grant execute on function private.recurso_ligado(text) to authenticated, service_role;

-- As telas precisam saber o que está ligado, e sistema_config só abre para administrador e financeiro: esta função devolve
-- só os nomes, nunca o conteúdo das chaves.
create or replace function public.recursos_ligados() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(substr(c.chave, 9) order by c.chave), '{}')
    from public.sistema_config c
   where c.chave like 'recurso\_%' and (c.valor ->> 'ligado')::boolean
$$;
revoke all on function public.recursos_ligados() from public, anon;
grant execute on function public.recursos_ligados() to authenticated, service_role;
