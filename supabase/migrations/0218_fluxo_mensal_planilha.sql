-- 0218 — Fluxo de caixa mensal no formato da planilha do contador: por empresa × mês × linha (Faturamento, Recebimento,
-- A Pagar CMV, Despesas Fixas…) × coluna (Provisão/Omie, Média dos meses, Realizado).
-- Só guarda o que alguém digitou à mão: o que vem do Omie (CMV, fixas e variáveis) e as médias são calculados na tela, e o
-- valor digitado vale no lugar do calculado (apagar a célula volta ao automático).

create table public.fin_fluxo_planilha (
  empresa        text not null check (empresa in ('VARELA', 'NAZÁRIO')),
  mes            date not null check (mes = date_trunc('month', mes)::date),
  linha          text not null check (linha in (
    'acumulado', 'faturamento', 'recebimento', 'credito', 'rec_variaveis', 'outros_rec',
    'cmv', 'fixas', 'variaveis', 'financeiras', 'outras', 'emprestimos', 'investimento', 'cg'
  )),
  coluna         text not null check (coluna in ('provisao', 'media', 'realizado')),
  valor          numeric(16, 2) not null,
  atualizado_por uuid references public.profiles(id),
  atualizado_em  timestamptz not null default now(),
  primary key (empresa, mes, linha, coluna)
);

alter table public.fin_fluxo_planilha enable row level security;

create policy ffmen_sel on public.fin_fluxo_planilha for select to authenticated using ((select private.fluxo_pode_ver()));
create policy ffmen_ins on public.fin_fluxo_planilha for insert to authenticated with check ((select private.fluxo_pode_editar()));
create policy ffmen_upd on public.fin_fluxo_planilha for update to authenticated using ((select private.fluxo_pode_editar())) with check ((select private.fluxo_pode_editar()));
create policy ffmen_del on public.fin_fluxo_planilha for delete to authenticated using ((select private.fluxo_pode_editar()));
