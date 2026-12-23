-- 0377 — Reabrir um mês do ponto não apaga mais o que tinha sido fechado.
--
-- Por quê: a reabertura apagava o saldo lançado e a cópia do espelho, e o novo fechamento gravava por cima de quem fechou e quando.
-- Depois disso não dava para saber o que constava antes (por exemplo, na folha que alguém já tinha assinado).
--
-- O que muda: ponto_reabrir_mes guarda antes a versão fechada (resumo, quem fechou, quem reabriu e por quê) e, de cada pessoa, o saldo
-- lançado e o espelho. O resto da reabertura é igual: só o administrador, com motivo, e o saldo sai do banco de horas. Só Administrador
-- e RH leem as versões; ninguém altera. Se o cadastro da pessoa for excluído, a cópia dela sai junto.
--
-- Funciona com o código antigo: a função mantém a assinatura. Pode rodar de novo.
-- Desfazer: recriar ponto_reabrir_mes como está na 0261. As tabelas podem ficar.

create table if not exists public.ponto_fechamento_versoes (
  id            uuid primary key default gen_random_uuid(),
  fechamento_id uuid not null references public.ponto_fechamentos (id) on delete cascade,
  versao        integer not null,
  resumo        jsonb,
  fechado_por   uuid references public.profiles (id) on delete set null,
  fechado_em    timestamptz,
  reaberto_por  uuid references public.profiles (id) on delete set null,
  reaberto_em   timestamptz not null default now(),
  motivo        text not null,
  unique (fechamento_id, versao)
);
comment on table public.ponto_fechamento_versoes is 'Cada fechamento de ponto que foi reaberto, como estava. Só ponto_reabrir_mes grava.';
create index if not exists ponto_fechamento_versoes_fechado_por_idx on public.ponto_fechamento_versoes (fechado_por);
create index if not exists ponto_fechamento_versoes_reaberto_por_idx on public.ponto_fechamento_versoes (reaberto_por);

create table if not exists public.ponto_fechamento_versao_pessoas (
  versao_id   uuid not null references public.ponto_fechamento_versoes (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  -- saldo que aquele fechamento tinha lançado no banco de horas (zero = não lançou nada)
  minutos     integer not null,
  -- espelho guardado naquele fechamento; nulo = o mês tinha sido fechado sem a cópia
  dados       jsonb,
  primary key (versao_id, employee_id)
);
comment on table public.ponto_fechamento_versao_pessoas is 'Saldo lançado e espelho de cada pessoa numa versão reaberta do fechamento.';
create index if not exists ponto_fechamento_versao_pessoas_employee_idx on public.ponto_fechamento_versao_pessoas (employee_id);

alter table public.ponto_fechamento_versoes enable row level security;
alter table public.ponto_fechamento_versao_pessoas enable row level security;
revoke all on public.ponto_fechamento_versoes, public.ponto_fechamento_versao_pessoas from public, anon, authenticated;
grant select on public.ponto_fechamento_versoes, public.ponto_fechamento_versao_pessoas to authenticated;
grant all on public.ponto_fechamento_versoes, public.ponto_fechamento_versao_pessoas to service_role;
drop policy if exists pfv_sel on public.ponto_fechamento_versoes;
create policy pfv_sel on public.ponto_fechamento_versoes for select to authenticated using ((select private.admin_ou_rh()));
drop policy if exists pfvp_sel on public.ponto_fechamento_versao_pessoas;
create policy pfvp_sel on public.ponto_fechamento_versao_pessoas for select to authenticated using ((select private.admin_ou_rh()));

create or replace function public.ponto_reabrir_mes(p_id uuid, p_motivo text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  f public.ponto_fechamentos;
  v uuid;
begin
  if not private.sou_admin() then raise exception 'Só o administrador reabre um mês fechado.' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'Diga o motivo da reabertura.' using errcode = 'P0001'; end if;
  select * into f from public.ponto_fechamentos where id = p_id and status = 'fechado' for update;
  if f.id is null then raise exception 'Fechamento não encontrado ou já reaberto.' using errcode = 'P0001'; end if;
  perform set_config('ponto.liberar', 'on', true);
  perform set_config('ponto.motivo', left(p_motivo, 300), true);
  insert into public.ponto_fechamento_versoes (fechamento_id, versao, resumo, fechado_por, fechado_em, reaberto_por, motivo)
  values (f.id, (select coalesce(max(x.versao), 0) + 1 from public.ponto_fechamento_versoes x where x.fechamento_id = f.id), f.resumo, f.fechado_por, f.fechado_em, auth.uid(), left(p_motivo, 500))
  returning id into v;
  insert into public.ponto_fechamento_versao_pessoas (versao_id, employee_id, minutos, dados)
  select v, coalesce(b.employee_id, e.employee_id), coalesce(b.minutos, 0), e.dados
    from (select m.employee_id, sum(m.minutos)::integer as minutos from public.ponto_banco_movimentos m where m.fechamento_id = f.id group by 1) b
    full join (select x.employee_id, x.dados from public.ponto_fechamento_espelhos x where x.fechamento_id = f.id) e on e.employee_id = b.employee_id;
  delete from public.ponto_banco_movimentos where fechamento_id = f.id;
  delete from public.ponto_fechamento_espelhos where fechamento_id = f.id;
  update public.ponto_fechamentos set status = 'reaberto', reaberto_por = auth.uid(), reaberto_em = now(), motivo_reabertura = left(p_motivo, 500) where id = f.id;
  perform set_config('ponto.liberar', '', true);
  perform set_config('ponto.motivo', '', true);
end $function$;
revoke all on function public.ponto_reabrir_mes(uuid, text) from public, anon;
grant execute on function public.ponto_reabrir_mes(uuid, text) to authenticated, service_role;
