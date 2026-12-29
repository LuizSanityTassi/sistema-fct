-- 0385 — Código do crachá do colaborador: EAN-13, um diferente para cada pessoa (inclusive as desligadas, para não ser reaproveitado).
-- Quem copia o código pode se passar pela pessoa no leitor: a coluna NÃO recebe grant select (0250) e sai só por rh_dados_pessoais,
-- para administrador e RH. Quem já está cadastrado começa sem código: o RH digita o do crachá atual ou gera um na ficha.
-- PUBLICAR ANTES DO CÓDIGO: o formulário novo grava esta coluna. Não mexe em dado e pode rodar de novo.
-- Desfazer: alter table public.employees drop column codigo_cracha;

alter table public.employees add column if not exists codigo_cracha text;
comment on column public.employees.codigo_cracha is 'Código de barras do crachá (EAN-13). Leitura só por rh_dados_pessoais (administrador e RH).';

alter table public.employees drop constraint if exists employees_codigo_cracha_check;
alter table public.employees add constraint employees_codigo_cracha_check check (codigo_cracha ~ '^[0-9]{13}$');
create unique index if not exists employees_codigo_cracha_key on public.employees (codigo_cracha) where codigo_cracha is not null;
