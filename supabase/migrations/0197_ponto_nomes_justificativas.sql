-- 0197 — ponto_nomes passa a devolver também quem enviou/decidiu uma justificativa de ponto visível.
create or replace function public.ponto_nomes(p_ids uuid[])
returns table(id uuid, nome text)
language sql stable security definer set search_path to 'public' as $function$
  select p.id, p.nome
    from public.profiles p
   where p.id = any (p_ids)
     and (
       exists (select 1 from public.ponto_ajustes a
                where (a.solicitado_por = p.id or a.decidido_por = p.id)
                  and (a.employee_id = private.meu_employee() or a.solicitado_por = auth.uid() or private.pode_ponto_filial(a.branch_id) or private.gerencio_func(a.employee_id)))
       or exists (select 1 from public.ponto_justificativas j
                   where (j.solicitado_por = p.id or j.decidido_por = p.id)
                     and (j.employee_id = private.meu_employee() or j.solicitado_por = auth.uid() or private.pode_ponto_filial(j.branch_id) or private.gerencio_func(j.employee_id)))
       or exists (select 1 from public.ponto_fechamentos f
                   where (f.fechado_por = p.id or f.reaberto_por = p.id) and private.pode_ponto_filial(f.branch_id))
     );
$function$;
