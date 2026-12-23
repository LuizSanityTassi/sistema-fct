-- 0384 — Conferência dos dados entre os módulos.
--
-- Por quê: número diferente entre telas, cadastro pela metade, lançamento repetido e registro sem filial só eram achados por acaso.
-- conferencia_dados_rodar() faz as contas e guarda o retrato; a tela Administração → Conferência dos dados mostra o que achou.
--
-- Só lê os dados dos módulos: a única gravação é o retrato, em conferencia_dados (que guarda 120 dias). Não corrige nada sozinha.
-- Uma conta que falha vira "não deu para conferir", nunca zero. Os exemplos trazem código de filial, matrícula e data, sem nome, CPF ou valor.
--
-- Desfazer: drop function public.conferencia_dados_rodar(); drop table public.conferencia_dados;

create table if not exists public.conferencia_dados (
  id uuid primary key default gen_random_uuid(),
  conferida_em timestamptz not null default now(),
  itens jsonb not null check (jsonb_typeof(itens) = 'array')
);
comment on table public.conferencia_dados is 'Retratos da conferência dos dados: [{chave, quantidade, exemplos, erro}]. Só a função conferencia_dados_rodar grava.';
create index if not exists conferencia_dados_quando_idx on public.conferencia_dados (conferida_em desc);

alter table public.conferencia_dados enable row level security;
create policy confd_sel on public.conferencia_dados for select to authenticated using ((select private.sou_admin()));
revoke all on public.conferencia_dados from anon, authenticated;
grant select on public.conferencia_dados to authenticated;
grant select on public.conferencia_dados to service_role;

create or replace function public.conferencia_dados_rodar()
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_itens jsonb := '[]'::jsonb;
  v_quando timestamptz;
  v_n bigint;
  v_ex text[];
  c record;
begin
  if not (coalesce((select auth.role()), '') = 'service_role' or (select private.sou_admin())) then
    raise exception 'Só o administrador confere os dados.' using errcode = '42501';
  end if;

  -- Cada conta devolve uma linha por caso, numa coluna só: o texto do exemplo. $1 é o dia de hoje em Brasília.
  for c in
    select * from (values
      -- números que têm de ser iguais
      ('venda_loja_vendedor', $q$
        select b.codigo || ' ' || to_char(f.data, 'DD/MM/YYYY') from public.vendas_filial_dia f
          join public.branches b on b.id = f.branch_id
          join (select branch_id, data, sum(venda) as venda from public.vendas_vendedor_dia where data between $1 - 35 and $1 - 1 group by 1, 2) v
            on v.branch_id = f.branch_id and v.data = f.data
         where f.data between $1 - 35 and $1 - 1 and abs(f.venda - v.venda) > 1$q$),
      ('venda_loja_grupo', $q$
        select b.codigo || ' ' || to_char(f.data, 'DD/MM/YYYY') from public.vendas_filial_dia f
          join public.branches b on b.id = f.branch_id
          join (select branch_id, data, sum(venda) as venda from public.vendas_grupo_dia where data between $1 - 35 and $1 - 1 group by 1, 2) v
            on v.branch_id = f.branch_id and v.data = f.data
         where f.data between $1 - 35 and $1 - 1 and abs(f.venda - v.venda) > 1$q$),
      ('omie_dia_lancamentos', $q$
        select d.empresa || ' ' || to_char(d.data, 'DD/MM/YYYY') from public.fin_caixa_omie_dias d
          left join (select empresa, data, sum(valor) filter (where natureza = 'P') as pago, sum(valor) filter (where natureza = 'R') as recebido
                       from public.fin_caixa_omie where data >= $1 - 120 group by 1, 2) o on o.empresa = d.empresa and o.data = d.data
         where d.data >= $1 - 120 and (abs(d.total_pago - coalesce(o.pago, 0)) > 0.05 or abs(d.total_recebido - coalesce(o.recebido, 0)) > 0.05)$q$),
      ('compra_itens', $q$
        select 'Pedido ' || p.numero || ' ' || p.filial_codigo from public.cmp_pedidos p
         where p.data_pedido >= $1 - 60 and p.qtd_itens <> (select count(*) from public.cmp_pedido_itens i where i.pedido_id = p.id)
        union all
        select 'Nota ' || n.numero || ' ' || n.filial_codigo from public.cmp_notas n
          left join (select i.nota_id, count(*) as q from public.cmp_nota_itens i join public.cmp_notas x on x.id = i.nota_id where x.data_entrada >= $1 - 60 group by 1) i on i.nota_id = n.id
         where n.data_entrada >= $1 - 60 and n.qtd_itens <> coalesce(i.q, 0)$q$),
      -- processamento pela metade
      ('caixa_nao_lido', $q$
        select b.codigo || ' ' || to_char(k.dia, 'DD/MM/YYYY') from public.caixa_coletas k join public.branches b on b.id = k.branch_id
         where k.dia between $1 - 30 and $1 - 1 and k.status = 'erro'$q$),
      ('conciliacao_vazia', $q$
        select to_char(k.criado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') from public.conc_conciliacoes k
         where not exists (select 1 from public.conc_itens i where i.conciliacao_id = k.id)$q$),
      -- repetidos
      ('cpf_repetido', $q$
        select string_agg(b.codigo || ' matrícula ' || coalesce(e.matricula, '—'), ' e ' order by b.codigo, e.matricula) from public.employees e
          join public.branches b on b.id = e.branch_id
         where e.status <> 'desligado' and length(regexp_replace(e.cpf, '\D', '', 'g')) = 11
         group by regexp_replace(e.cpf, '\D', '', 'g') having count(*) > 1$q$),
      ('ponto_repetido', $q$
        select b.codigo || ' ' || to_char(date_trunc('minute', m.momento) at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') from public.ponto_marcacoes m
          join public.branches b on b.id = m.branch_id
         where not m.anulada and m.momento >= ($1 - 60)::timestamp at time zone 'America/Sao_Paulo'
         group by b.codigo, m.employee_id, date_trunc('minute', m.momento) having count(*) > 1$q$),
      ('sangria_repetida', $q$
        select b.codigo || ' ' || to_char(s.data_retirada, 'DD/MM/YYYY') from public.caixa_sangrias s join public.branches b on b.id = s.branch_id
         where s.situacao <> 'cancelada' group by b.codigo, s.branch_id, s.data_retirada, s.valor having count(*) > 1$q$),
      ('lancamento_repetido', $q$
        select coalesce(b.codigo, 'sem filial') || ' ' || to_char(l.data, 'DD/MM/YYYY') || ' (' || count(*) || ' vezes)' from public.fin_lancamentos l
          left join public.branches b on b.id = l.branch_id
         group by b.codigo, l.branch_id, l.categoria_id, l.tipo, l.data, l.competencia, l.valor, l.descricao having count(*) > 1$q$),
      -- cadastro que não fecha
      ('login_de_desligado', $q$
        select b.codigo || ' matrícula ' || coalesce(e.matricula, '—') from public.profiles p join public.employees e on e.id = p.employee_id
          join public.branches b on b.id = e.branch_id where p.ativo and e.status = 'desligado'$q$),
      ('funcionario_sem_cpf', $q$
        select b.codigo || ' matrícula ' || coalesce(e.matricula, '—') from public.employees e join public.branches b on b.id = e.branch_id
         where e.status <> 'desligado' and length(regexp_replace(coalesce(e.cpf, ''), '\D', '', 'g')) <> 11$q$),
      ('funcionario_filial_inativa', $q$
        select b.codigo || ' matrícula ' || coalesce(e.matricula, '—') from public.employees e join public.branches b on b.id = e.branch_id
         where e.status <> 'desligado' and not b.ativo$q$),
      ('jornada_sobreposta', $q$
        select distinct b.codigo || ' matrícula ' || coalesce(e.matricula, '—') from public.ponto_vinculos x
          join public.ponto_vinculos y on y.employee_id = x.employee_id and y.id > x.id
           and x.inicio <= coalesce(y.fim, 'infinity'::date) and y.inicio <= coalesce(x.fim, 'infinity'::date)
          join public.employees e on e.id = x.employee_id join public.branches b on b.id = e.branch_id where e.status <> 'desligado'$q$),
      -- registro sem ligação
      ('compra_sem_filial', $q$
        select n.filial_codigo || ' nota ' || n.numero from public.cmp_notas n where n.branch_id is null and n.data_entrada >= $1 - 60
        union all
        select p.filial_codigo || ' pedido ' || p.numero from public.cmp_pedidos p where p.branch_id is null and p.data_pedido >= $1 - 60$q$),
      ('boleto_sem_filial', $q$
        select 'Vence em ' || to_char(p.vencimento, 'DD/MM/YYYY') from public.conc_pendencias p
         where p.branch_id is null and p.status in ('pendente', 'em_analise') and p.vencimento >= $1$q$),
      -- filial sem configuração (só as lojas que vendem; a última conta mostra as ativas que não vendem)
      ('filial_sem_cnpj', $q$select b.codigo from public.branches b where b.ativo and b.codigo ~ '^F\d{3}$' and length(regexp_replace(coalesce(b.cnpj, ''), '\D', '', 'g')) <> 14$q$),
      ('filial_sem_responsavel', $q$
        select b.codigo from public.branches b where b.ativo and b.responsavel_employee_id is null and coalesce(btrim(b.responsavel_nome), '') = ''
           and exists (select 1 from public.vendas_filial_dia v where v.branch_id = b.id and v.data >= $1 - 7)$q$),
      ('filial_sem_meta', $q$
        select b.codigo from public.branches b where b.ativo
           and exists (select 1 from public.vendas_filial_dia v where v.branch_id = b.id and v.data >= $1 - 7)
           and not exists (select 1 from public.vendas_metas m where m.branch_id = b.id and m.mes = date_trunc('month', $1)::date)$q$),
      ('filial_sem_venda', $q$
        select b.codigo from public.branches b where b.ativo and b.codigo ~ '^F\d{3}$'
           and not exists (select 1 from public.vendas_filial_dia v where v.branch_id = b.id and v.data >= $1 - 7)$q$)
    ) as t(chave, consulta)
  loop
    begin
      execute format('with casos(t) as (%s) select (select count(*) from casos), array(select t from casos order by t limit 10)', c.consulta) into v_n, v_ex using v_hoje;
      v_itens := v_itens || jsonb_build_object('chave', c.chave, 'quantidade', v_n, 'exemplos', to_jsonb(v_ex), 'erro', null);
    exception when others then
      v_itens := v_itens || jsonb_build_object('chave', c.chave, 'quantidade', null, 'exemplos', '[]'::jsonb, 'erro', left(sqlerrm, 200));
    end;
  end loop;

  delete from public.conferencia_dados where conferida_em < now() - interval '120 days';
  insert into public.conferencia_dados (itens) values (v_itens) returning conferida_em into v_quando;
  return v_quando;
end $$;
revoke all on function public.conferencia_dados_rodar() from public, anon;
grant execute on function public.conferencia_dados_rodar() to authenticated, service_role;
