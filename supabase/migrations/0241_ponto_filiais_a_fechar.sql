-- Filiais que marcaram ponto no mês e ainda não têm o mês fechado.
--
-- Por quê: a Central de pendências só sabia se existia algum fechamento no mês. Quando a primeira filial fechava, o aviso sumia
-- para todas. Agora ela diz quantas faltam e quais.
--
-- A filial é a do ponto do funcionário (employees.ponto_filial_id), a mesma da tela de Fechamento. Marcação anulada não conta.
-- Só administrador e RH chamam: são eles que fecham o mês. Security definer com a permissão conferida dentro, porque a regra de
-- acesso linha a linha em ponto_marcacoes deixaria a conta lenta. Sem esta migração a Central avisa que falta fechar, sem o número.
-- Para desfazer: drop function public.ponto_filiais_a_fechar(date);

create or replace function public.ponto_filiais_a_fechar(p_competencia date)
returns table (branch_id uuid, codigo text, nome text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_mes date := date_trunc('month', p_competencia)::date;
  v_de timestamptz := v_mes::timestamp at time zone 'America/Sao_Paulo';
  v_ate timestamptz := (v_mes + interval '1 month') at time zone 'America/Sao_Paulo';
begin
  if not private.admin_ou_rh() then
    raise exception 'Só Administrador e RH acompanham o fechamento do ponto.' using errcode = 'P0001';
  end if;
  return query
    select b.id, b.codigo, b.nome
    from public.branches b
    where exists (
        select 1 from public.employees e
        join public.ponto_marcacoes m on m.employee_id = e.id
        where e.ponto_filial_id = b.id and m.momento >= v_de and m.momento < v_ate and not m.anulada
      )
      and not exists (
        select 1 from public.ponto_fechamentos f
        where f.branch_id = b.id and f.competencia = v_mes and f.status = 'fechado'
      )
    order by b.codigo;
end $$;
revoke all on function public.ponto_filiais_a_fechar(date) from public, anon;
grant execute on function public.ponto_filiais_a_fechar(date) to authenticated;
