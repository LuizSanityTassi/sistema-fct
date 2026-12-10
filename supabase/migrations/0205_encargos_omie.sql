-- 0205 — Juros, multas e descontos do Omie no Caixa contábil (pedido do Luiz em 10/12/2026).
-- A planilha do Fluxo de Caixa do Omie traz o valor do título (sem juros/multa e sem abater o desconto); esses valores
-- nascem na baixa do título. O robô do caixa (0129) passa a ler também, dia a dia, as baixas de contas a pagar (BXCP)
-- pela data de pagamento e guarda aqui cada juro, multa e desconto por baixa e filial. Nada entra no Caixa contábil
-- sozinho: quem lança é a pessoa, na aba "Importar novo mês", um lote por mês (desfazível).
-- Tabelas novas, nada existente muda. Leitura: administrador, financeiro e contador. Gravação: só o robô (chave de serviço).

create table if not exists public.fin_encargos_omie (
  id bigint generated always as identity primary key,
  empresa text not null check (empresa in ('varela', 'nazario')),
  data date not null,                              -- data do pagamento
  tipo text not null check (tipo in ('juros', 'multa', 'desconto')),
  titulo text not null default '',                 -- número do título (como aparece no Omie)
  cod_titulo text not null default '',
  cod_baixa text not null default '',
  cod_movcc text not null default '',
  categoria_titulo text not null default '',       -- código da categoria do título no Omie
  valor_pago numeric(18, 2) not null default 0,    -- valor pago na baixa (conferência)
  departamento_codigo text not null default '',
  departamento_nome text,
  branch_id uuid references public.branches(id) on delete set null,
  divisao text not null default 'baixa',           -- de onde veio a divisão por loja: baixa, título ou sem departamento
  valor numeric(18, 2) not null check (valor > 0),
  descricao text not null,                         -- a mesma descrição do lançamento: é a trava contra duplicidade
  coletado_em timestamptz not null default now()
);
create index if not exists fin_encargos_omie_dia_idx on public.fin_encargos_omie (empresa, data);
create index if not exists fin_encargos_omie_data_idx on public.fin_encargos_omie (data);

-- um registro por empresa e dia lido inteiro (o robô só grava depois de conferir o total de baixas do Omie)
create table if not exists public.fin_encargos_omie_dias (
  empresa text not null check (empresa in ('varela', 'nazario')),
  data date not null,
  baixas integer not null,
  com_encargo integer not null default 0,
  coletado_em timestamptz not null default now(),
  primary key (empresa, data)
);

alter table public.fin_encargos_omie enable row level security;
alter table public.fin_encargos_omie_dias enable row level security;
drop policy if exists feo_sel on public.fin_encargos_omie;
create policy feo_sel on public.fin_encargos_omie for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador')));
drop policy if exists feod_sel on public.fin_encargos_omie_dias;
create policy feod_sel on public.fin_encargos_omie_dias for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador')));
revoke insert, update, delete on public.fin_encargos_omie, public.fin_encargos_omie_dias from anon, authenticated;
