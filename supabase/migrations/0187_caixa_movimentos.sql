-- Retiradas de caixa de verdade (pedido do Luiz, 02/12/2026): a tela Retiradas de caixa usava o dinheiro informado no
-- fechamento de cada caixa (Relatório de Diferenças, Rel_0122), que não pega a retirada feita durante o dia (o caixa
-- fecha com R$ 0,00). Ex.: F422 27–28/11/2026: Trier 8.027,00 × portal 1.235,00.
-- Agora o robô lê no Trier a "Movimentos Caixa Balcão" (Rel_0047), movimento por movimento, e guarda aqui. Retirada =
-- saída (S) com histórico de retirada de caixa ("RETIRADA DE CAIXA P/ DEPOSITO", código 2 no Trier).
-- Só cria coisas novas. Esta tabela é um espelho do Trier: cada busca de uma filial × dia de abertura substitui o que
-- havia daquela filial × dia (o original fica no Trier).

create table if not exists public.caixa_movimentos (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  dia_abertura date not null,               -- o dia pedido ao Trier (data de abertura do caixa)
  data date not null,                       -- data do movimento
  hora time,
  numero_caixa integer,
  valor numeric(14,2) not null,
  tipo text not null,                       -- E = entrada, S = saída
  moeda text,
  operador text,
  historico_cod integer,
  historico text,
  observacao text,
  coletado_em timestamptz not null default now()
);
create index if not exists caixa_mov_data on public.caixa_movimentos (data, branch_id);
create index if not exists caixa_mov_abertura on public.caixa_movimentos (branch_id, dia_abertura);

-- o que já foi buscado (filial × dia de abertura), com ou sem movimento, e o erro, se deu
create table if not exists public.caixa_movimentos_coletas (
  branch_id uuid not null references public.branches(id),
  dia date not null,
  movimentos integer not null default 0,
  erro text,
  coletado_em timestamptz not null default now(),
  primary key (branch_id, dia)
);

alter table public.caixa_movimentos enable row level security;
alter table public.caixa_movimentos_coletas enable row level security;
revoke all on public.caixa_movimentos, public.caixa_movimentos_coletas from anon;
create policy cmov_sel on public.caixa_movimentos for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador')));
create policy cmovc_sel on public.caixa_movimentos_coletas for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador')));

-- grava uma filial × dia de uma vez (o robô, com a service_role): troca os movimentos daquele dia de abertura pelos
-- que vieram agora e anota a busca. Com erro, só anota (os movimentos já guardados ficam).
create or replace function public.caixa_movimentos_gravar(p_branch uuid, p_dia date, p_movimentos jsonb, p_erro text default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_qtd integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Só o robô grava os movimentos de caixa.' using errcode = 'P0001';
  end if;
  if p_erro is null then
    delete from public.caixa_movimentos where branch_id = p_branch and dia_abertura = p_dia;
    insert into public.caixa_movimentos (branch_id, dia_abertura, data, hora, numero_caixa, valor, tipo, moeda, operador, historico_cod, historico, observacao)
    select p_branch, p_dia, m.data, m.hora, m.numero_caixa, m.valor, m.tipo, m.moeda, m.operador, m.historico_cod, m.historico, m.observacao
      from jsonb_to_recordset(coalesce(p_movimentos, '[]'::jsonb)) as m(
             data date, hora time, numero_caixa integer, valor numeric, tipo text, moeda text, operador text,
             historico_cod integer, historico text, observacao text);
    get diagnostics v_qtd = row_count;
  end if;
  insert into public.caixa_movimentos_coletas (branch_id, dia, movimentos, erro, coletado_em)
  values (p_branch, p_dia, v_qtd, left(p_erro, 500), now())
  on conflict (branch_id, dia) do update
    set movimentos = case when excluded.erro is null then excluded.movimentos else public.caixa_movimentos_coletas.movimentos end,
        erro = excluded.erro, coletado_em = now();
  return v_qtd;
end;
$$;
revoke all on function public.caixa_movimentos_gravar(uuid, date, jsonb, text) from public, anon, authenticated;
grant execute on function public.caixa_movimentos_gravar(uuid, date, jsonb, text) to service_role;
