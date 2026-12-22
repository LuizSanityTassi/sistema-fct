-- 0224 — Chamados: quem vê, o que cada um pode mudar, primeira resposta e fila do WhatsApp (pedido do dono em 22/12/2026).
-- 1. RH e Financeiro deixam de ver os chamados de manutenção. Continuam vendo só os que a própria pessoa abriu ou atende.
-- 2. Chamado sem filial deixa de aparecer para todo mundo; conta desativada e relógio de ponto não leem nem gravam nada.
-- 3. Pela API, cada um só grava as colunas que a tela grava, e a mudança de situação segue as mesmas regras da tela.
-- 4. Primeira resposta só conta de quem atende. Reabrir recomeça o prazo (prazo_desde).
-- 5. Histórico e anexo saem com o autor verdadeiro.
-- 6. Quem atende passa a ver os colegas do setor em "Atribuir a" (antes só apareciam os perfis que a pessoa já enxergava).
-- 7. Fila do WhatsApp: reserva para não mandar duas vezes, nova tentativa com espera e nada de chamado já encerrado.
-- 8. Os nomes de pessoas que cada um enxerga não mudam (prof_sel dependia de quem vê o chamado).
-- Aplicar ANTES de publicar o código que usa prazo_desde e wpp_reservar_fila, numa transação só e em horário calmo.
-- O código anterior continua funcionando com ela; só o chamado reaberto aparece com o prazo estourado até o código novo entrar.
-- Para desfazer: supabase/reverter/0224_chamados_acesso_e_prazo.sql

-- Se alguma consulta longa estiver usando estas tabelas, desiste em 5 s em vez de parar o portal: é só rodar de novo.
set local lock_timeout = '5s';
lock table public.profiles, public.ticket_history, public.ticket_comments, public.ticket_attachments, public.tickets, public.wpp_fila in access exclusive mode;

-- ---------- quem é a pessoa ----------

-- security definer: as regras de profiles leem tickets, então as de tickets não podem ler profiles direto (recursão)
create or replace function private.conta_ativa()
returns boolean language sql stable security definer set search_path = private, public as $$
  select coalesce((select p.ativo and p.papel <> 'relogio' from public.profiles p where p.id = auth.uid()), false);
$$;

/* Quem atende cada setor: espelha papelAtende() de src/lib/chamados/rotulos.ts. */
create or replace function private.perfil_atende(p_uid uuid, p_categoria public.ticket_category)
returns boolean language sql stable security definer set search_path = private, public as $$
  select coalesce((
    select p.ativo and p.papel <> 'relogio' and (
      p.papel = 'admin' or p.admin_sistema
      or (p_categoria = 'manutencao' and (p.papel = 'manutencao' or p.equipe_manutencao))
      or (p_categoria = 'rh' and p.papel = 'rh')
      or (p_categoria = 'financeiro' and p.papel = 'financeiro')
      or (p_categoria = 'compras' and p.papel = 'compras')
      or (p_categoria = 'marketing' and p.papel = 'marketing')
      or (p_categoria <> 'rh' and p.papel = 'ti')
    ) from public.profiles p where p.id = p_uid), false);
$$;

/* RH e Financeiro enxergam todas as filiais, mas não os chamados de manutenção delas. */
create or replace function private.sem_ver_manutencao()
returns boolean language sql stable security definer set search_path = private, public as $$
  select coalesce((select p.papel in ('rh', 'financeiro') from public.profiles p where p.id = auth.uid()), false);
$$;

/* Atende o chamado ou foi quem abriu: são os únicos que geram histórico. */
create or replace function private.participa_ticket(t uuid)
returns boolean language sql stable security definer set search_path = private, public as $$
  select private.conta_ativa() and exists (
    select 1 from public.tickets k
     where k.id = t and (k.solicitante = auth.uid() or k.responsavel = auth.uid() or private.perfil_atende(auth.uid(), k.categoria)));
$$;

revoke all on function private.conta_ativa(), private.perfil_atende(uuid, public.ticket_category), private.sem_ver_manutencao(), private.participa_ticket(uuid) from public, anon;
grant execute on function private.conta_ativa(), private.perfil_atende(uuid, public.ticket_category), private.sem_ver_manutencao(), private.participa_ticket(uuid) to authenticated;

-- ---------- quem vê ----------
-- tk_sel e pode_ver_ticket são a mesma regra: a primeira em forma rápida (uma conta por consulta), a segunda para as tabelas filhas.

drop policy if exists tk_sel on public.tickets;
create policy tk_sel on public.tickets for select to authenticated using (
  (select private.conta_ativa()) and (
    (select private.sou_admin())
    or solicitante = (select auth.uid())
    or responsavel = (select auth.uid())
    or (categoria = 'rh' and (select private.tem_papel('rh')))
    or (categoria = 'financeiro' and (select private.tem_papel('financeiro')))
    or (categoria = 'manutencao' and (select private.tem_papel('manutencao')))
    or (categoria = 'compras' and (select private.tem_papel('compras')))
    or (categoria = 'marketing' and (select private.tem_papel('marketing')))
    or (categoria <> 'rh' and (
      (select private.tem_papel('ti'))
      or (branch_id = any ((select private.filiais_visiveis())::uuid[])
          and (categoria <> 'manutencao' or not (select private.sem_ver_manutencao())))
    ))
  )
);

create or replace function private.pode_ver_ticket(t uuid)
returns boolean language sql stable security definer set search_path = private, public as $$
  select conta_ativa() and exists (
    select 1 from public.tickets k where k.id = t and (
      sou_admin()
      or k.solicitante = auth.uid()
      or k.responsavel = auth.uid()
      or (k.categoria = 'rh' and tem_papel('rh'))
      or (k.categoria = 'financeiro' and tem_papel('financeiro'))
      or (k.categoria = 'manutencao' and tem_papel('manutencao'))
      or (k.categoria = 'compras' and tem_papel('compras'))
      or (k.categoria = 'marketing' and tem_papel('marketing'))
      or (k.categoria <> 'rh' and (
        tem_papel('ti')
        or (k.branch_id is not null and pode_ver_filial(k.branch_id)
            and (k.categoria <> 'manutencao' or not sem_ver_manutencao()))))
    )
  );
$$;

/* A pessoa aparece em algum chamado do alcance de quem consulta? É a regra que pode_ver_ticket tinha até aqui: conciliação e
   fluxo de caixa dependem dela para mostrar nomes e escolher responsáveis. Só mostra a pessoa, nunca o chamado. */
create or replace function private.pessoa_em_chamado(p uuid)
returns boolean language sql stable security definer set search_path = private, public as $$
  select exists (
    select 1 from public.tickets k where (k.solicitante = p or k.responsavel = p) and (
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
$$;
revoke all on function private.pessoa_em_chamado(uuid) from public, anon;
grant execute on function private.pessoa_em_chamado(uuid) to authenticated;

drop policy if exists prof_sel on public.profiles;
create policy prof_sel on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or (select private.sou_admin())
  or (select private.tem_papel('rh', 'ti'))
  or private.pessoa_em_chamado(id)
);

-- ---------- o que cada um grava ----------

drop policy if exists tk_ins on public.tickets;
create policy tk_ins on public.tickets for insert to authenticated
  with check (solicitante = (select auth.uid()) and status = 'aberto' and (select private.conta_ativa()));

drop policy if exists tk_upd on public.tickets;
create policy tk_upd on public.tickets for update to authenticated
  using ((select private.conta_ativa()) and (solicitante = (select auth.uid()) or responsavel = (select auth.uid()) or private.perfil_atende((select auth.uid()), categoria)))
  with check ((select private.conta_ativa()) and (solicitante = (select auth.uid()) or responsavel = (select auth.uid()) or private.perfil_atende((select auth.uid()), categoria)));

-- número, datas, primeira resposta, categoria, loja e solicitante não se mudam pela API
revoke insert, update on public.tickets from anon, authenticated;
grant insert (titulo, descricao, categoria, subcategoria, prioridade, branch_id, solicitante, status) on public.tickets to authenticated;
grant update (status, responsavel, prioridade, resolved_at) on public.tickets to authenticated;

revoke insert, update on public.ticket_history, public.ticket_comments, public.ticket_attachments from anon, authenticated;
grant insert (ticket_id, author_id, acao, de, para) on public.ticket_history to authenticated;
grant insert (ticket_id, author_id, comentario) on public.ticket_comments to authenticated;
grant insert (ticket_id, nome, storage_path, uploaded_by) on public.ticket_attachments to authenticated;

drop policy if exists th_ins on public.ticket_history;
create policy th_ins on public.ticket_history for insert to authenticated
  with check (author_id = (select auth.uid()) and acao in ('aberto', 'status', 'responsavel', 'prioridade') and private.participa_ticket(ticket_id));

drop policy if exists ta_ins on public.ticket_attachments;
create policy ta_ins on public.ticket_attachments for insert to authenticated
  with check (uploaded_by = (select auth.uid()) and private.pode_ver_ticket(ticket_id) and storage_path ~ ('^chamados/' || ticket_id::text || '/[^/]+$'));

-- ---------- atribuir ----------

/* Quem pode receber um chamado do setor. Só responde a quem atende o setor: o cargo Manutenção não lê os perfis dos colegas. */
create or replace function public.chamados_atendentes(p_categoria public.ticket_category)
returns table (id uuid, nome text, papel public.app_role)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nome, p.papel from public.profiles p
   where private.perfil_atende(auth.uid(), p_categoria) and private.perfil_atende(p.id, p_categoria)
   order by p.nome;
$$;
revoke all on function public.chamados_atendentes(public.ticket_category) from public, anon;
grant execute on function public.chamados_atendentes(public.ticket_category) to authenticated;

-- ---------- prazo ----------

alter table public.tickets add column if not exists prazo_desde timestamptz;
comment on column public.tickets.prazo_desde is 'Início do prazo da primeira resposta: a abertura ou a última reabertura.';
-- sem mexer em updated_at (é a ordem da lista)
alter table public.tickets disable trigger t_ticket_upd;
update public.tickets set prazo_desde = created_at where prazo_desde is null;
alter table public.tickets enable trigger t_ticket_upd;
alter table public.tickets alter column prazo_desde set default now(), alter column prazo_desde set not null;

-- ---------- regras da mudança ----------
-- Vale para quem está logado. Ações do servidor (sem usuário) passam direto. Só confere o que mudou de fato: comentário,
-- anexo e exclusão de filial ou usuário também atualizam o chamado.

create or replace function private.t_ticket_regras()
returns trigger language plpgsql security definer set search_path = private, public as $$
declare
  eu uuid := auth.uid();
  atende boolean;
  dono boolean;
  permitidas public.ticket_status[] := '{}';
begin
  if eu is null then return new; end if;
  -- calculado com o chamado como estava: ninguém vira atendente se nomeando responsável
  atende := coalesce(old.responsavel = eu, false) or private.perfil_atende(eu, old.categoria);
  dono := coalesce(old.solicitante = eu, false);

  if new.prioridade is distinct from old.prioridade and not atende then
    raise exception 'Só quem atende muda a prioridade.' using errcode = '42501';
  end if;

  if new.responsavel is distinct from old.responsavel then
    if not atende then raise exception 'Só quem atende define o responsável.' using errcode = '42501'; end if;
    if new.responsavel is not null and not private.perfil_atende(new.responsavel, old.categoria) then
      raise exception 'Essa pessoa não atende os chamados deste setor.' using errcode = 'P0001';
    end if;
  end if;

  if new.status is distinct from old.status then
    -- espelha TRANSICOES e TRANSICOES_SOLICITANTE de src/lib/chamados/rotulos.ts
    if atende then
      permitidas := case old.status
        when 'aberto' then '{em_analise,em_atendimento,cancelado}'
        when 'em_analise' then '{em_atendimento,aguardando_usuario,aguardando_terceiro,resolvido,cancelado}'
        when 'em_atendimento' then '{aguardando_usuario,aguardando_terceiro,resolvido,cancelado}'
        when 'aguardando_usuario' then '{em_atendimento,resolvido,cancelado}'
        when 'aguardando_terceiro' then '{em_atendimento,resolvido,cancelado}'
        else '{aberto}' end::public.ticket_status[];
    elsif dono then
      permitidas := case old.status
        when 'aberto' then '{cancelado}'
        when 'aguardando_usuario' then '{em_atendimento}' -- respondeu num comentário
        when 'resolvido' then '{aberto}'
        when 'cancelado' then '{aberto}'
        else '{}' end::public.ticket_status[];
    end if;
    if not (new.status = any (permitidas)) then
      raise exception 'Não é possível mudar a situação de "%" para "%".', old.status, new.status using errcode = 'P0001';
    end if;
    -- as datas são do servidor, não de quem pede
    new.resolved_at := case new.status when 'resolvido' then now() when 'aberto' then null else old.resolved_at end;
  else
    new.resolved_at := old.resolved_at;
  end if;

  if new.status = 'aberto' and old.status in ('resolvido', 'cancelado') then
    new.prazo_desde := now();
    new.primeira_resposta_em := null;
  elsif new.primeira_resposta_em is null
    and (new.status is distinct from old.status or new.responsavel is distinct from old.responsavel)
    and atende
    -- quem abriu só responde a si mesmo se também for o responsável
    and (not dono or coalesce(new.responsavel = eu, false)) then
    new.primeira_resposta_em := now();
  end if;
  return new;
end;
$$;
revoke all on function private.t_ticket_regras() from public, anon, authenticated;
drop trigger if exists t_ticket_regras on public.tickets;
create trigger t_ticket_regras before update on public.tickets for each row execute function private.t_ticket_regras();

-- Situação e responsável já contam na regra acima; comentário conta aqui, só de quem atende. Também sobe o chamado na lista.
create or replace function private.t_ticket_primeira_resposta()
returns trigger language plpgsql security definer set search_path = private, public as $$
declare v_autor uuid := coalesce(new.author_id, auth.uid());
begin
  update public.tickets k
     set primeira_resposta_em = case
           when k.primeira_resposta_em is null and v_autor is not null
            and (k.responsavel = v_autor or (k.solicitante is distinct from v_autor and private.perfil_atende(v_autor, k.categoria)))
           then now() else k.primeira_resposta_em end,
         updated_at = now()
   where k.id = new.ticket_id;
  return null;
end;
$$;
drop trigger if exists t_ticket_history_resposta on public.ticket_history;

create or replace function private.t_ticket_anexo()
returns trigger language plpgsql security definer set search_path = private, public as $$
begin
  update public.tickets set updated_at = now() where id = new.ticket_id;
  return null;
end;
$$;
revoke all on function private.t_ticket_anexo() from public, anon, authenticated;
drop trigger if exists t_ticket_anexo on public.ticket_attachments;
create trigger t_ticket_anexo after insert on public.ticket_attachments for each row execute function private.t_ticket_anexo();

-- ---------- fila do WhatsApp ----------

-- O que o agente já tinha abandonado (5 falhas ou 2 dias) não pode sair agora de uma vez. Só na primeira aplicação.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wpp_fila' and column_name = 'reservado_ate') then
    update public.wpp_fila set tentativas = 8
     where enviado_em is null and tentativas < 8 and (tentativas >= 5 or criado_em < now() - interval '2 days');
  end if;
end;
$$;
alter table public.wpp_fila add column if not exists reservado_ate timestamptz;
comment on column public.wpp_fila.reservado_ate is 'Até quando ninguém mais pega este item: enviando agora ou esperando para tentar de novo.';

/* Entrega ao agente o que mandar e reserva por 10 minutos, para duas rodadas não mandarem o mesmo aviso. Mensagem de teste vale 2 dias. */
create or replace function public.wpp_reservar_fila(p_limite integer default 20)
returns table (id bigint, ticket_id uuid, grupo_jid text, mensagem text)
language sql security definer set search_path = '' as $$
  with pega as (
    select f.id from public.wpp_fila f
      left join public.tickets k on k.id = f.ticket_id
     where f.enviado_em is null and f.tentativas < 8
       and (f.reservado_ate is null or f.reservado_ate < now())
       and case when f.ticket_id is null then f.mensagem is not null and f.criado_em >= now() - interval '2 days'
                else k.status not in ('resolvido', 'cancelado') end
     order by f.criado_em
     limit least(greatest(p_limite, 1), 50)
     for update of f skip locked
  )
  update public.wpp_fila f set reservado_ate = now() + interval '10 minutes'
    from pega where f.id = pega.id
  returning f.id, f.ticket_id, f.grupo_jid, f.mensagem;
$$;
revoke all on function public.wpp_reservar_fila(integer) from public, anon, authenticated;
grant execute on function public.wpp_reservar_fila(integer) to service_role;
