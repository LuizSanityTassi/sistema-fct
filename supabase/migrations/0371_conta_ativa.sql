-- 0371 — Conta desativada para de ler e gravar na hora, e o nome do usuário só muda pelo administrador
--
-- Por quê:
--   1. Desativar uma pessoa derruba o login, mas o acesso já aberto no aparelho vale por até uma hora. Nesse tempo o papel e as
--      filiais caíam na hora, e o que a pessoa lia "como ela mesma" (chamados que abriu, conversas, avisos, telas liberadas) ou
--      "como qualquer login" (filiais, categorias, jornadas) continuava aberto pela API.
--   2. A pessoa podia trocar o próprio nome pela API, e o nome assina a auditoria, os chamados e os pedidos de acesso.
--
-- Como: uma regra a mais em cada uma dessas tabelas, que só RESTRINGE. As regras que já existem não mudam, e quem está ativo
-- continua vendo exatamente o mesmo. `profiles` fica de fora de propósito: é lendo o próprio cadastro que o portal diz que a conta
-- foi desativada. Serviço (service_role) não passa por aqui.
--
-- Funciona com o código antigo e com o novo. Pode rodar de novo.
-- Para desfazer: `drop policy conta_ativa on …` nas tabelas da lista e em storage.objects; recriar private.proteger_campos_perfil()
-- como na migração 0209; drop function private.conta_ativa().

create or replace function private.conta_ativa()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.ativo from public.profiles p where p.id = (select auth.uid())), false)
$$;
comment on function private.conta_ativa() is 'Quem está chamando tem conta ativa no portal? Sem cadastro, responde não.';
revoke all on function private.conta_ativa() from public, anon;
grant execute on function private.conta_ativa() to authenticated, service_role;

do $$
declare
  -- tabelas em que alguma regra olha só o id da pessoa
  pela_pessoa constant text[] := array[
    'acesso_solicitacoes', 'acesso_telas', 'aud_checklists', 'aud_precificacao_itens', 'aud_precificacoes', 'avisos', 'caixa_sangrias', 'coord_checklists',
    'fin_fluxo_classes', 'fin_fluxo_diario', 'fin_fluxo_motivos', 'fin_fluxo_notas', 'fin_fluxo_pagar', 'fin_fluxo_pagar_importacoes', 'fin_fluxo_planilha',
    'fin_fluxo_previsoes', 'ia_conversas', 'ia_mensagens', 'ia_uso', 'ponto_ajustes', 'ponto_justificativas', 'sangria_anexos', 'ticket_attachments',
    'ticket_comments', 'ticket_gastos', 'ticket_history', 'tickets', 'venda_comprovantes', 'vendas_vendedor_vinculo'];
  t text;
begin
  for t in
    select unnest(pela_pessoa)
    union
    -- e as abertas a qualquer login
    select p.tablename::text from pg_policies p
     where p.schemaname = 'public' and p.permissive = 'PERMISSIVE' and p.tablename <> 'profiles'
       and p.roles && '{authenticated,public}'::name[] and (p.qual = 'true' or p.with_check = 'true')
  loop
    if to_regclass(format('public.%I', t)) is not null then
      execute format('drop policy if exists conta_ativa on public.%I', t);
      execute format(
        'create policy conta_ativa on public.%I as restrictive for all to authenticated using ((select private.conta_ativa())) with check ((select private.conta_ativa()))', t);
    end if;
  end loop;
end $$;

-- arquivos: o documento da filial abria para qualquer login, e o anexo do chamado para quem abriu
drop policy if exists conta_ativa on storage.objects;
create policy conta_ativa on storage.objects as restrictive for all to authenticated
  using ((select private.conta_ativa())) with check ((select private.conta_ativa()));

create or replace function private.proteger_campos_perfil()
returns trigger
language plpgsql
security definer
set search_path to 'private', 'public'
as $function$
begin
  -- ninguém tira o próprio bloqueio, nem administrador
  if auth.uid() is not null and new.id = auth.uid() then
    new.modulos_bloqueados := old.modulos_bloqueados;
  end if;
  if auth.uid() is null or private.sou_admin() then
    return new;
  end if;
  new.id                  := old.id;
  new.papel               := old.papel;
  new.branch_id           := old.branch_id;
  new.ativo               := old.ativo;
  new.email               := old.email;
  new.employee_id         := old.employee_id;
  new.regional            := old.regional;
  new.admin_sistema       := old.admin_sistema;
  new.equipe_manutencao   := old.equipe_manutencao;
  new.convite_enviado_em  := old.convite_enviado_em;
  new.modulos_bloqueados  := old.modulos_bloqueados;
  new.papeis_leitura      := old.papeis_leitura;
  -- o nome assina a auditoria, os chamados e os pedidos de acesso
  new.nome                := old.nome;
  new.created_at          := old.created_at;
  return new;
end;
$function$;
