-- 0262 — Escala 5x2: publicar troca a oficial de uma vez
--
-- Publicar eram duas gravações: a oficial do período saía e só depois a nova entrava. Se a segunda falhasse, a filial ficava sem
-- escala oficial, e a que saiu não volta (escala substituída não muda). Agora as duas mudanças acontecem juntas ou nenhuma acontece,
-- e duas pessoas publicando para a mesma filial e período passam uma de cada vez. As regras do gatilho esc_simulacoes_regras e as
-- permissões da tabela continuam valendo: a função roda com o acesso de quem publica.
--
-- Funciona com o código antigo, que não usa a função. Pode rodar de novo.
-- Para desfazer: drop function public.esc_publicar(uuid, boolean, timestamptz);

create or replace function public.esc_publicar(p_id uuid, p_continua boolean, p_lida_em timestamptz)
 returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  s public.esc_simulacoes;
  v_anterior uuid;
begin
  select * into s from public.esc_simulacoes where id = p_id for update;
  if s.id is null then raise exception 'Esta opção não existe mais ou você não tem acesso a essa filial.' using errcode = 'P0001'; end if;
  if s.situacao <> 'rascunho' then raise exception 'Esta opção já foi publicada. Atualize a página.' using errcode = 'P0001'; end if;
  if s.atualizado_em is distinct from p_lida_em then raise exception 'A escala mudou enquanto era publicada. Confira como ficou e publique de novo.' using errcode = 'P0001'; end if;

  perform pg_advisory_xact_lock(hashtextextended(format('esc_publicar %s %s-%s', s.branch_id, s.ano, s.mes), 0));
  update public.esc_simulacoes set situacao = 'substituida'
   where branch_id = s.branch_id and ano = s.ano and mes = s.mes and situacao = 'oficial'
  returning id into v_anterior;
  update public.esc_simulacoes set situacao = 'oficial', continua = coalesce(p_continua, false) where id = s.id;
  return v_anterior;
end $$;
comment on function public.esc_publicar(uuid, boolean, timestamptz) is 'Publica a opção como escala oficial da filial no período e tira a anterior, na mesma transação. p_lida_em = atualizado_em da opção que a pessoa conferiu. Devolve a que saiu, ou nulo.';
revoke all on function public.esc_publicar(uuid, boolean, timestamptz) from public, anon;
grant execute on function public.esc_publicar(uuid, boolean, timestamptz) to authenticated, service_role;
