-- 0216 — Aviso no sino para a manutenção: chamado de manutenção aberto ou gasto lançado (pedido do Luiz em 17/12/2026).
-- A tabela avisos (0122) só aceitava o tipo 'envio_omie'. Aqui entra 'chamado_manutencao'. Só AMPLIA a lista: os avisos que
-- já existem continuam válidos. Quem cria o aviso para os outros é o servidor (service_role); a pessoa só lê e marca como lido.

alter table public.avisos drop constraint if exists avisos_tipo_check;
alter table public.avisos add constraint avisos_tipo_check check (tipo in ('envio_omie', 'chamado_manutencao'));
