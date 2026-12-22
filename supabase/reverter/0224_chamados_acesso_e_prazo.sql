-- Desfaz a 0224 e volta às regras que estavam em produção em 22/12/2026 (copiadas do banco, não das migrações antigas).
-- Ordem: primeiro volte o código publicado; depois rode este arquivo.
-- Ficam as colunas prazo_desde e reservado_ate (não atrapalham). Não dá para recuperar a primeira resposta zerada numa reabertura.

drop trigger if exists t_ticket_regras on public.tickets;
drop trigger if exists t_ticket_anexo on public.ticket_attachments;
drop function if exists private.t_ticket_regras();
drop function if exists private.t_ticket_anexo();
drop function if exists public.wpp_reservar_fila(integer);
drop function if exists public.chamados_atendentes(public.ticket_category);

drop policy if exists tk_sel on public.tickets;
create policy tk_sel on public.tickets for select to authenticated using ((( SELECT private.sou_admin() AS sou_admin) OR (solicitante = ( SELECT auth.uid() AS uid)) OR (responsavel = ( SELECT auth.uid() AS uid)) OR ((categoria = 'rh'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['rh'::app_role]) AS tem_papel)) OR ((categoria = 'financeiro'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['financeiro'::app_role]) AS tem_papel)) OR ((categoria = 'manutencao'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['manutencao'::app_role]) AS tem_papel)) OR ((categoria = 'compras'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['compras'::app_role]) AS tem_papel)) OR ((categoria = 'marketing'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['marketing'::app_role]) AS tem_papel)) OR ((categoria <> 'rh'::ticket_category) AND (( SELECT private.tem_papel(VARIADIC ARRAY['ti'::app_role]) AS tem_papel) OR ((branch_id IS NULL) OR (branch_id = ANY (( SELECT private.filiais_visiveis() AS filiais_visiveis)::uuid[])))))));

drop policy if exists prof_sel on public.profiles;
create policy prof_sel on public.profiles for select to authenticated using (((id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.sou_admin() AS sou_admin) OR ( SELECT private.tem_papel(VARIADIC ARRAY['rh'::app_role, 'ti'::app_role]) AS tem_papel) OR (EXISTS ( SELECT 1 FROM tickets k WHERE (((k.solicitante = profiles.id) OR (k.responsavel = profiles.id)) AND private.pode_ver_ticket(k.id))))));
drop function if exists private.pessoa_em_chamado(uuid);

drop policy if exists tk_ins on public.tickets;
create policy tk_ins on public.tickets for insert to authenticated with check ((solicitante = ( SELECT auth.uid() AS uid)));

drop policy if exists tk_upd on public.tickets;
create policy tk_upd on public.tickets for update to authenticated using ((( SELECT private.sou_admin() AS sou_admin) OR ( SELECT private.tem_papel(VARIADIC ARRAY['ti'::app_role]) AS tem_papel) OR (responsavel = ( SELECT auth.uid() AS uid)) OR (solicitante = ( SELECT auth.uid() AS uid)) OR ((categoria = 'rh'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['rh'::app_role]) AS tem_papel)) OR ((categoria = 'financeiro'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['financeiro'::app_role]) AS tem_papel)) OR ((categoria = 'manutencao'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['manutencao'::app_role]) AS tem_papel)) OR ((categoria = 'compras'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['compras'::app_role]) AS tem_papel)) OR ((categoria = 'marketing'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['marketing'::app_role]) AS tem_papel)))) with check ((( SELECT private.sou_admin() AS sou_admin) OR ( SELECT private.tem_papel(VARIADIC ARRAY['ti'::app_role]) AS tem_papel) OR (responsavel = ( SELECT auth.uid() AS uid)) OR (solicitante = ( SELECT auth.uid() AS uid)) OR ((categoria = 'rh'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['rh'::app_role]) AS tem_papel)) OR ((categoria = 'financeiro'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['financeiro'::app_role]) AS tem_papel)) OR ((categoria = 'manutencao'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['manutencao'::app_role]) AS tem_papel)) OR ((categoria = 'compras'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['compras'::app_role]) AS tem_papel)) OR ((categoria = 'marketing'::ticket_category) AND ( SELECT private.tem_papel(VARIADIC ARRAY['marketing'::app_role]) AS tem_papel))));

drop policy if exists th_ins on public.ticket_history;
create policy th_ins on public.ticket_history for insert to authenticated with check (private.pode_ver_ticket(ticket_id));

drop policy if exists ta_ins on public.ticket_attachments;
create policy ta_ins on public.ticket_attachments for insert to authenticated with check (private.pode_ver_ticket(ticket_id));

CREATE OR REPLACE FUNCTION private.pode_ver_ticket(t uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'private', 'public'
AS $function$
  select exists (
    select 1 from public.tickets k where k.id = t and (
      sou_admin()
      or k.solicitante = auth.uid()
      or k.responsavel = auth.uid()
      or (k.categoria = 'rh' and tem_papel('rh'))
      or (k.categoria = 'financeiro' and tem_papel('financeiro'))
      or (k.categoria = 'manutencao' and tem_papel('manutencao'))
      or (k.categoria = 'compras' and tem_papel('compras'))
      or (k.categoria = 'marketing' and tem_papel('marketing'))
      or (k.categoria <> 'rh' and (tem_papel('ti') or pode_ver_filial(k.branch_id)))
    )
  );
$function$;

CREATE OR REPLACE FUNCTION private.t_ticket_primeira_resposta()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'private', 'public'
AS $function$
declare v_autor uuid := coalesce(new.author_id, auth.uid());
begin
  if v_autor is null then return null; end if;
  update public.tickets
     set primeira_resposta_em = coalesce(primeira_resposta_em, now())
   where id = new.ticket_id and primeira_resposta_em is null and solicitante is distinct from v_autor;
  return null;
end;
$function$;

create trigger t_ticket_history_resposta after insert on public.ticket_history for each row execute function private.t_ticket_primeira_resposta();

grant insert, update on public.tickets, public.ticket_history, public.ticket_comments, public.ticket_attachments to anon, authenticated;

drop function if exists private.participa_ticket(uuid);
drop function if exists private.sem_ver_manutencao();
drop function if exists private.perfil_atende(uuid, public.ticket_category);
drop function if exists private.conta_ativa();
