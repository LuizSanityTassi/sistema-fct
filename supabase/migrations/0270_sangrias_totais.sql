-- Totais das sangrias por situação: os cartões das telas de sangrias.
--
-- Por quê: o portal somava em cima de uma leitura que o Supabase corta em 1.000 linhas. Aqui o banco soma todas, de uma vez.
-- Vale a regra de acesso da tabela: cada pessoa soma só as sangrias que vê.
-- O código antigo não usa esta função. Sem ela, o portal lê todas as páginas e soma sozinho: o número é o mesmo, só demora mais.
-- Para desfazer: drop function public.sangrias_totais(date, date, uuid, uuid);

create or replace function public.sangrias_totais(p_de date, p_ate date, p_filial uuid default null, p_conta uuid default null)
returns table (situacao text, qtd bigint, valor numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.situacao, count(*), sum(s.valor)
    from public.caixa_sangrias s
   where s.data_deposito between p_de and p_ate
     and (p_filial is null or s.branch_id = p_filial)
     and (p_conta is null or s.conta_id = p_conta)
   group by s.situacao;
$$;
revoke all on function public.sangrias_totais(date, date, uuid, uuid) from public, anon;
grant execute on function public.sangrias_totais(date, date, uuid, uuid) to authenticated;
