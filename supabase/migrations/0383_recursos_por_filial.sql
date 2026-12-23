-- 0383 — Recursos: testar em algumas filiais antes de ligar para todas.
--
-- sistema_config continua com uma chave por recurso; o valor ganha "filiais": {"ligado": false, "filiais": ["id", ...]}.
-- "ligado" segue querendo dizer "para todos", então private.recurso_ligado() e public.recursos_ligados() não mudam.
-- Valem por filial os dois recursos em que a regra é do banco e olha uma filial de cada vez: aprovar computador novo no leitor e
-- só quem enviou apaga o anexo. Nada muda até o administrador escolher as filiais. Não mexe em dado e pode rodar de novo.
-- Desfazer: rodar de novo ponto_leitor_garantir da 0236 e sanx_del e vcpa_del da 0271; depois
--   drop function private.anexo_so_de_quem_enviou(text, uuid); drop function private.recurso_ligado_na_filial(text, uuid);

create or replace function private.recurso_ligado_na_filial(p_recurso text, p_branch uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select coalesce((c.valor ->> 'ligado')::boolean, false) or coalesce(c.valor -> 'filiais' ? p_branch::text, false)
      from public.sistema_config c where c.chave = 'recurso_' || p_recurso), false)
$$;
comment on function private.recurso_ligado_na_filial(text, uuid) is 'Recurso ligado para todos ou em teste nesta filial?';
revoke all on function private.recurso_ligado_na_filial(text, uuid) from public, anon;
grant execute on function private.recurso_ligado_na_filial(text, uuid) to authenticated, service_role;

create or replace function public.ponto_leitor_garantir(p_branch uuid, p_leitor uuid, p_nome text) returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare
  eu uuid := auth.uid();
  v_equipe boolean;
  v_gestor boolean;
  v_atual record;
  v_id uuid;
  v_chave text;
  v_segredo text;
begin
  if eu is null or not (private.pode_ver_filial(p_branch) or private.relogio_da_filial(p_branch)) then
    raise exception 'Este relógio não atende esta filial.' using errcode = 'P0001';
  end if;
  select id, branch_id, ativo, segredo_cifrado into v_atual from public.ponto_leitores where id = p_leitor;
  if v_atual.id is not null and v_atual.branch_id = p_branch and v_atual.ativo and v_atual.segredo_cifrado is not null then
    return jsonb_build_object('id', v_atual.id);
  end if;

  v_equipe := private.sou_admin() or private.tem_papel('rh', 'ti');
  v_gestor := v_equipe or (private.relogio_da_filial(p_branch) and not private.recurso_ligado_na_filial('ponto_aprovar_leitor', p_branch));
  if not v_gestor then
    if v_atual.id is not null
       or exists (select 1 from public.ponto_leitores l where l.branch_id = p_branch and l.ativado_em is not null)
       or not (private.relogio_da_filial(p_branch) or (private.tem_papel('gerente', 'coordenador') and private.pode_ver_filial(p_branch))) then
      return jsonb_build_object('precisa_admin', true);
    end if;
  end if;

  -- o computador mudou de filial: o leitor antigo dele deixa de valer
  if v_atual.id is not null and v_atual.ativo then
    update public.ponto_leitores set ativo = false, segredo_cifrado = null where id = v_atual.id;
    insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_novo)
    values (eu, 'editar', 'ponto_leitores', v_atual.id, jsonb_build_object('leitor', 'trocou de filial'));
  end if;

  v_segredo := encode(gen_random_bytes(32), 'hex');
  select decrypted_secret into v_chave from vault.decrypted_secrets where name = 'ponto_digital_chave';
  insert into public.ponto_leitores (branch_id, nome, segredo_cifrado, ativado_em, criado_por, conferido_em, conferido_por)
  values (p_branch, left(p_nome, 100), pgp_sym_encrypt(v_segredo, v_chave), now(), eu, case when v_equipe then now() end, case when v_equipe then eu end)
  returning id into v_id;
  insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_novo)
  values (eu, 'criar', 'ponto_leitores', v_id, jsonb_build_object('branch_id', p_branch, 'leitor', 'ativado ao abrir o relógio'));
  return jsonb_build_object('id', v_id, 'segredo', v_segredo);
end $$;

-- a filial do registro é lida pela função, sem depender do que a pessoa enxerga
create or replace function private.anexo_so_de_quem_enviou(p_tipo text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.recurso_ligado_na_filial('anexo_so_quem_enviou', case p_tipo
    when 'sangria' then (select s.branch_id from public.caixa_sangrias s where s.id = p_id)
    when 'comprovante' then (select v.branch_id from public.venda_comprovantes v where v.id = p_id)
  end)
$$;
revoke all on function private.anexo_so_de_quem_enviou(text, uuid) from public, anon;
grant execute on function private.anexo_so_de_quem_enviou(text, uuid) to authenticated, service_role;

drop policy if exists sanx_del on public.sangria_anexos;
create policy sanx_del on public.sangria_anexos for delete to authenticated
  using (
    private.pode_anexar_sangria(sangria_id)
    and (enviado_por = (select auth.uid()) or (select private.sou_admin()) or (select private.tem_papel('financeiro'))
         or not private.anexo_so_de_quem_enviou('sangria', sangria_id))
  );

drop policy if exists vcpa_del on public.venda_comprovante_anexos;
create policy vcpa_del on public.venda_comprovante_anexos for delete to authenticated
  using (
    private.pode_anexar_comprovante(comprovante_id)
    and (enviado_por = (select auth.uid()) or (select private.sou_admin()) or (select private.tem_papel('financeiro'))
         or not private.anexo_so_de_quem_enviou('comprovante', comprovante_id))
  );
