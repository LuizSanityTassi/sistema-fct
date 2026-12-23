-- 0236 — Leitor de digital: cada computador ativado passa a ser conferido por um administrador.
-- Desde a 0160 o login do relógio ativa o leitor sozinho em qualquer computador (pedido de 23/11/2026: a digital já vem
-- liberada). Isso continua. O que entra:
--   1) quem ativou é registrado como conferido só quando foi Administrador, RH ou TI; os outros aparecem nas pendências do
--      administrador até alguém confirmar o computador ou desativar;
--   2) interruptor "recurso_ponto_aprovar_leitor" (0232), DESLIGADO: ligado, o login do relógio só ativa o primeiro computador
--      da filial, e os seguintes esperam Administrador, RH ou TI abrir o relógio uma vez neles (a regra da 0120).
-- Os leitores ativados antes da 0160 já entram como conferidos: naquela época valia a regra da 0120.
-- Desfazer: rodar de novo ponto_leitor_garantir da 0120 com a troca da 0160 e ponto_leitores_lista da 0120.

alter table public.ponto_leitores
  add column if not exists conferido_em timestamptz,
  add column if not exists conferido_por uuid references public.profiles (id) on delete set null;
comment on column public.ponto_leitores.conferido_em is 'Quando um administrador confirmou que este computador é da filial. Vazio = ninguém conferiu.';
create index if not exists ponto_leitores_conferido_por_idx on public.ponto_leitores (conferido_por) where conferido_por is not null;

update public.ponto_leitores set conferido_em = ativado_em
 where conferido_em is null and ativado_em < timestamptz '2026-11-23 00:00:00-03';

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
  v_gestor := v_equipe or (private.relogio_da_filial(p_branch) and not private.recurso_ligado('ponto_aprovar_leitor'));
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

-- a lista ganha a coluna conferido_em (mudar o retorno exige recriar a função)
drop function if exists public.ponto_leitores_lista();
create function public.ponto_leitores_lista()
returns table (id uuid, branch_id uuid, nome text, ativo boolean, ativado_em timestamptz, codigo_expira timestamptz, ultimo_uso timestamptz, conferido_em timestamptz)
language sql stable security definer set search_path to 'public' as $$
  select l.id, l.branch_id, l.nome, l.ativo, l.ativado_em, l.codigo_expira, l.ultimo_uso, l.conferido_em
    from public.ponto_leitores l
   where private.sou_admin() and l.ativado_em is not null
   order by l.criado_em desc;
$$;
revoke all on function public.ponto_leitores_lista() from public, anon;
grant execute on function public.ponto_leitores_lista() to authenticated;

create or replace function public.ponto_leitor_conferir(p_leitor uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null or not private.sou_admin() then
    raise exception 'Só administradores conferem leitor de digital.' using errcode = 'P0001';
  end if;
  update public.ponto_leitores set conferido_em = now(), conferido_por = auth.uid() where id = p_leitor and ativo and conferido_em is null;
  if not found then raise exception 'Este leitor já foi conferido ou desativado. Atualize a página.' using errcode = 'P0001'; end if;
  insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_novo)
  values (auth.uid(), 'editar', 'ponto_leitores', p_leitor, jsonb_build_object('leitor', 'conferido'));
end $$;
revoke all on function public.ponto_leitor_conferir(uuid) from public, anon;
grant execute on function public.ponto_leitor_conferir(uuid) to authenticated;
