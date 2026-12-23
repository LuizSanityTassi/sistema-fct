-- 0382 — private.funcionarios_do_ponto(): pergunta uma vez só quem é a pessoa.
--
-- Na 0379 o banco juntava a primeira parte da função com a segunda e refazia as perguntas ("é gerente?", "quais filiais?") para cada
-- funcionário: cerca de 240 ms para um gerente com 420 funcionários. "materialized" obriga a responder uma vez e guardar: 3 ms.
-- A resposta é a mesma (testes/banco/ponto-mais-rapido.test.ts). Só troca a função: não muda regra nem dado. Pode rodar de novo.
-- Desfazer: rodar de novo a definição que está na 0379.
create or replace function private.funcionarios_do_ponto()
returns uuid[]
language sql
stable
security definer
set search_path = private, public
as $$
  with eu as materialized (
    select private.sou_admin() or private.tem_papel('rh') as todos,
           private.tem_papel('gerente') as gerente,
           private.filiais_visiveis() as lojas,
           private.filiais_da_coordenacao() as regional,
           private.meu_employee() as sou,
           private.equipe_do_gerente() as equipe
  )
  select coalesce(array_agg(e.id), '{}'::uuid[])
    from public.employees e, eu
   where eu.todos
      -- funcionário sem filial do ponto: o gerente vê, como antes
      or (eu.gerente and (e.ponto_filial_id is null or e.ponto_filial_id = any (eu.lojas)))
      or e.ponto_filial_id = any (eu.regional)
      or e.id = eu.sou
      or e.id = any (eu.equipe);
$$;
