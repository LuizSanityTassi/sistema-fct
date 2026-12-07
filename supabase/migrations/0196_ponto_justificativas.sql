-- 0196 — Justificativa de ponto pelo próprio colaborador.
-- Até aqui só o gestor "justificava" (lançando ausência: atestado, abono, licença). Agora o colaborador justifica a
-- própria falta, atraso ou saída antecipada — com motivo e, se tiver, o atestado/declaração em anexo — e o gestor da
-- filial (ou RH/admin) decide:
--   • abonar   → vira ausência (atestado / licença / abono) e o dia deixa de contar como falta ou débito;
--   • registrar → aceita a explicação, mas o débito continua (fica no espelho e na auditoria);
--   • recusar  → com o motivo para o colaborador.
-- Mesmas regras de ouro do ponto: ninguém decide a própria justificativa, mês fechado só com o administrador (com
-- motivo), tudo vai para audit_logs.

create table public.ponto_justificativas (
  id             uuid primary key default gen_random_uuid(),
  employee_id    uuid not null references public.employees(id) on delete cascade,
  branch_id      uuid not null references public.branches(id),
  inicio         date not null,
  fim            date not null,
  motivo_tipo    text not null check (motivo_tipo in ('atestado_medico', 'declaracao_comparecimento', 'licenca', 'transporte', 'pessoal', 'outro')),
  motivo         text not null check (length(btrim(motivo)) between 3 and 500),
  anexo_path     text,
  anexo_nome     text check (anexo_nome is null or length(anexo_nome) <= 200),
  status         text not null default 'pendente' check (status in ('pendente', 'aprovado', 'recusado', 'cancelado')),
  efeito         text check (efeito in ('abonar', 'registrar')),
  ausencia_id    uuid references public.ponto_ausencias(id) on delete set null,
  solicitado_por uuid references public.profiles(id) on delete set null,
  solicitado_em  timestamptz not null default now(),
  decidido_por   uuid references public.profiles(id) on delete set null,
  decidido_em    timestamptz,
  resposta       text check (resposta is null or length(resposta) <= 500),
  check (fim >= inicio),
  check (fim - inicio <= 30),
  check ((status = 'aprovado') = (efeito is not null)),
  -- o anexo fica na pasta do próprio funcionário (a política do Storage confere quem pode ler)
  check (anexo_path is null or anexo_path like 'ponto-justificativas/' || employee_id::text || '/%')
);
create index ponto_justificativas_employee_idx on public.ponto_justificativas (employee_id, inicio);
create index ponto_justificativas_branch_status_idx on public.ponto_justificativas (branch_id, status);
create index ponto_justificativas_solicitado_por_idx on public.ponto_justificativas (solicitado_por);
create index ponto_justificativas_decidido_por_idx on public.ponto_justificativas (decidido_por);
create index ponto_justificativas_ausencia_idx on public.ponto_justificativas (ausencia_id);

-- mês fechado trava a justificativa nova e a decisão (o mesmo gatilho das ausências: filial do ponto + início)
create trigger t_ponto_justificativas_fechado before insert or update on public.ponto_justificativas
  for each row execute function private.ponto_travar_fechado();
create trigger t_ponto_justificativas_audit after insert or update on public.ponto_justificativas
  for each row execute function private.ponto_auditar();

alter table public.ponto_justificativas enable row level security;
-- vê: o próprio colaborador, quem enviou, quem vê o ponto da filial e o gerente responsável
create policy pjus_sel on public.ponto_justificativas for select to authenticated
  using (
    employee_id = (select private.meu_employee())
    or solicitado_por = (select auth.uid())
    or (select private.pode_ponto_filial(ponto_justificativas.branch_id))
    or employee_id = any ((select private.equipe_do_gerente())::uuid[])
  );
-- envia: o próprio colaborador (ou quem gere o ponto dele), sempre como pendente; a decisão só pela função
create policy pjus_ins on public.ponto_justificativas for insert to authenticated
  with check (
    status = 'pendente' and efeito is null and ausencia_id is null and decidido_por is null and decidido_em is null and resposta is null
    and solicitado_por = (select auth.uid())
    and (employee_id = (select private.meu_employee()) or (select private.gere_ponto_func(ponto_justificativas.employee_id)))
    and branch_id = (select private.filial_do_func(ponto_justificativas.employee_id))
  );

-- ============================================================================================ decidir
create function public.ponto_decidir_justificativa(p_id uuid, p_decisao text, p_resposta text, p_motivo_fechado text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  j public.ponto_justificativas;
  admin boolean := private.sou_admin();
  aus uuid;
begin
  if p_decisao is null or p_decisao not in ('abonar', 'registrar', 'recusar') then
    raise exception 'Decisão inválida.' using errcode = 'P0001';
  end if;
  select * into j from public.ponto_justificativas where id = p_id for update;
  if j.id is null then raise exception 'Justificativa não encontrada.' using errcode = 'P0001'; end if;
  if j.status <> 'pendente' then raise exception 'Esta justificativa já foi decidida.' using errcode = 'P0001'; end if;
  if not (private.pode_rh_filial(j.branch_id) or private.gerencio_func(j.employee_id)) then
    raise exception 'Só o gestor da filial, o RH ou o administrador decidem.' using errcode = 'P0001';
  end if;
  if not admin and (j.solicitado_por = auth.uid() or j.employee_id = private.meu_employee()) then
    raise exception 'Você não pode decidir uma justificativa sua ou do seu próprio ponto.' using errcode = 'P0001';
  end if;
  if p_decisao = 'recusar' and coalesce(btrim(p_resposta), '') = '' then
    raise exception 'Diga o motivo da recusa.' using errcode = 'P0001';
  end if;

  if private.ponto_mes_fechado(j.branch_id, j.inicio) or private.ponto_mes_fechado(j.branch_id, j.fim) then
    if not admin or coalesce(btrim(p_motivo_fechado), '') = '' then
      raise exception 'O ponto deste mês está fechado: só o administrador decide, informando o motivo.' using errcode = 'P0001';
    end if;
    perform set_config('ponto.liberar', 'on', true);
  end if;
  perform set_config('ponto.motivo', left(coalesce(nullif(btrim(p_motivo_fechado), ''), 'Justificativa: ' || j.motivo), 300), true);

  if p_decisao = 'abonar' then
    if exists (select 1 from public.ponto_ausencias a where a.employee_id = j.employee_id and a.inicio <= j.fim and a.fim >= j.inicio) then
      raise exception 'Já existe uma ausência lançada nesse período. Remova a outra antes de abonar, ou aceite sem abonar.' using errcode = 'P0001';
    end if;
    insert into public.ponto_ausencias (employee_id, tipo, inicio, fim, observacao, registrado_por)
    values (
      j.employee_id,
      case j.motivo_tipo when 'atestado_medico' then 'atestado' when 'licenca' then 'licenca' else 'abono' end,
      j.inicio,
      j.fim,
      left('Justificativa do colaborador: ' || j.motivo, 300),
      auth.uid()
    )
    returning id into aus;
  end if;

  update public.ponto_justificativas
     set status = case when p_decisao = 'recusar' then 'recusado' else 'aprovado' end,
         efeito = case when p_decisao = 'recusar' then null else p_decisao end,
         ausencia_id = aus,
         decidido_por = auth.uid(),
         decidido_em = now(),
         resposta = nullif(btrim(p_resposta), '')
   where id = j.id;
  perform set_config('ponto.liberar', '', true);
  perform set_config('ponto.motivo', '', true);
end $$;
revoke all on function public.ponto_decidir_justificativa(uuid, text, text, text) from public, anon;
grant execute on function public.ponto_decidir_justificativa(uuid, text, text, text) to authenticated;

create function public.ponto_cancelar_justificativa(p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.ponto_justificativas set status = 'cancelado', decidido_por = auth.uid(), decidido_em = now()
   where id = p_id and status = 'pendente' and (solicitado_por = auth.uid() or private.sou_admin());
  if not found then raise exception 'Só quem enviou cancela, e só enquanto está pendente.' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.ponto_cancelar_justificativa(uuid) from public, anon;
grant execute on function public.ponto_cancelar_justificativa(uuid) to authenticated;

-- ============================================================================================ anexo (Storage)
-- documentos/ponto-justificativas/<employee_id>/<arquivo>: envia quem pode justificar por ele; lê quem vê o ponto dele.
create function private.pode_anexar_justificativa(pasta text) returns boolean
language sql stable security definer set search_path = private, public as $$
  select case
    when pasta ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then pasta::uuid = private.meu_employee() or private.gere_ponto_func(pasta::uuid)
    else false
  end;
$$;
create function private.pode_ver_anexo_justificativa(pasta text) returns boolean
language sql stable security definer set search_path = private, public as $$
  select case
    when pasta ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then private.pode_ver_ponto_func(pasta::uuid)
    else false
  end;
$$;

create policy ponto_justificativa_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos' and (storage.foldername(name))[1] = 'ponto-justificativas' and private.pode_anexar_justificativa((storage.foldername(name))[2]));
create policy ponto_justificativa_select on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = 'ponto-justificativas' and private.pode_ver_anexo_justificativa((storage.foldername(name))[2]));
-- apagar só o que a própria pessoa acabou de enviar (limpeza quando o registro não entra)
create policy ponto_justificativa_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = 'ponto-justificativas' and owner_id = (select auth.uid())::text);
