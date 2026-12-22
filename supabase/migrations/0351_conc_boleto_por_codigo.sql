-- Conciliação DDA x Trier: o boleto é achado pelo código dele, e não só pela filial que está na chave.
--
-- A chave de um boleto é o código dele mais a filial. No boleto da matriz a filial é a do título que casou: quando o título aparece ou
-- some, a chave muda. A pendência antiga ficava aberta para sempre e a conta já enviada à Omie voltava para a lista "a enviar" (só o
-- código de barras, na hora do envio, barrava a repetição).
--
-- 1) conc_pendencias_dos_codigos: as pendências de um boleto em qualquer filial. A conciliação passa a ter uma por boleto.
-- 2) "Já enviada" passa a valer pelo código de barras, em todas as conciliações. O registro do envio guarda as outras chaves que marcou
--    (outras_chaves): desfazer o envio desmarca exatamente as mesmas, senão uma conta a pagar ficaria escondida.
-- 3) Título sem boleto ganhou o fornecedor na chave (src/lib/conciliacao/chave.ts). O que foi enviado antes disso continua reconhecido.
--
-- Nada é apagado e a filial mostrada não muda. Funciona com o código antigo (ele não usa a função e os gatilhos só marcam mais).
-- Não mexe na estrutura de conc_itens; a carga do fim altera só os itens de boletos já enviados que estão com outra filial na chave.
-- Voltar atrás: recriar as duas funções de gatilho como na 0117, drop function public.conc_pendencias_dos_codigos(text[]) e
-- alter table public.conc_enviados_omie drop column outras_chaves. Os índices e private.barra44 podem ficar.

create index if not exists conc_pendencias_codigo_idx on public.conc_pendencias (split_part(chave, '|', 1));
create index if not exists conc_boletos_atuais_codigo_idx on public.conc_boletos_atuais (split_part(chave, '|', 1));
-- boletos cujo envio alguém desfez (o envio automático espera a pessoa)
create index if not exists conc_enviados_omie_barra_desfeita_idx on public.conc_enviados_omie (barra) where desfeito_em is not null;

-- Código de barras em 44 dígitos: a mesma conta de normalizarBarra (src/lib/conciliacao/duplicidade.ts). O banco guarda ora o código,
-- ora a linha digitável (47 dígitos em boleto, 48 em arrecadação).
create or replace function private.barra44(p_barra text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case length(d.v)
           when 47 then substr(d.v, 1, 4) || substr(d.v, 33, 15) || substr(d.v, 5, 5) || substr(d.v, 11, 10) || substr(d.v, 22, 10)
           when 48 then substr(d.v, 1, 11) || substr(d.v, 13, 11) || substr(d.v, 25, 11) || substr(d.v, 37, 11)
           else nullif(d.v, '')
         end
    from (select regexp_replace(coalesce(p_barra, ''), '\D', '', 'g') as v) d
$$;
revoke all on function private.barra44(text) from public, anon, authenticated;

-- ---------- pendências do boleto ----------

-- security definer porque, com a permissão de quem chama, o banco não usa o índice acima e relê a tabela inteira (1,5 s a cada 500
-- boletos, com 60 mil pendências). Quem pode ler é o mesmo de cpend_sel; os outros recebem nada, como na tabela.
create or replace function public.conc_pendencias_dos_codigos(p_codigos text[])
returns setof public.conc_pendencias
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.sou_admin() or private.tem_papel('financeiro', 'contador')
          or current_setting('role', true) = 'service_role'
          or (current_setting('role', true) in ('none', '') and session_user in ('postgres', 'supabase_admin'))) then
    return;
  end if;
  return query select p.* from public.conc_pendencias p where split_part(p.chave, '|', 1) = any (p_codigos);
end $$;
comment on function public.conc_pendencias_dos_codigos(text[]) is 'Pendências da conciliação DDA x Trier pelo código da conta (a chave sem a filial). Só administrador, financeiro e contador.';
revoke all on function public.conc_pendencias_dos_codigos(text[]) from public, anon;
grant execute on function public.conc_pendencias_dos_codigos(text[]) to authenticated, service_role;

-- ---------- "já enviada" pelo código de barras ----------

alter table public.conc_enviados_omie add column if not exists outras_chaves text[] not null default '{}';
comment on column public.conc_enviados_omie.outras_chaves is 'Outras chaves desta conta em conc_itens (boleto com outra filial, título com o fornecedor na chave) marcadas como enviadas junto. Mantida pelo gatilho de conc_itens.';

-- Item novo de conta que já foi enviada: nasce marcado (0117), agora também quando o envio foi com outra chave.
create or replace function private.conc_itens_envio_ao_criar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_chave text;
  v_data  timestamptz;
begin
  select e.chave, e.enviado_em into v_chave, v_data
    from public.conc_enviados_omie e where e.chave = new.chave and e.desfeito_em is null;
  if v_chave is null and new.barra is not null then
    select e.chave, e.enviado_em into v_chave, v_data
      from public.conc_enviados_omie e where e.barra = private.barra44(new.barra) and e.desfeito_em is null;
  elsif v_chave is null and new.chave like 'TR%~%' then
    -- título enviado quando a chave ainda não tinha o fornecedor: só vale se for do mesmo (o envio guarda até 80 letras do nome)
    select e.chave, e.enviado_em into v_chave, v_data
      from public.conc_enviados_omie e
     where e.chave = regexp_replace(new.chave, '~[^|]*', '') and e.desfeito_em is null and e.beneficiario = left(new.fornecedor, 80);
  end if;
  if v_chave <> new.chave then
    update public.conc_enviados_omie set outras_chaves = array_append(outras_chaves, new.chave)
     where chave = v_chave and not (new.chave = any (outras_chaves));
  end if;
  new.enviado_em := v_data;
  return new;
end $$;
revoke all on function private.conc_itens_envio_ao_criar() from public, anon, authenticated;

-- Enviou, desfez ou apagou o envio: acompanha em todas as conciliações que têm a mesma conta, com qualquer uma das chaves dela.
create or replace function private.conc_itens_marcar_envio() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_envio  public.conc_enviados_omie;
  v_chaves text[];
  v_data   timestamptz;
begin
  if tg_op = 'DELETE' then
    v_envio := old;
  else
    v_envio := new;
  end if;
  v_chaves := v_envio.chave || v_envio.outras_chaves;
  if v_envio.chave like 'DDA%' then
    v_chaves := v_chaves || array(select a.chave from public.conc_boletos_atuais a where split_part(a.chave, '|', 1) = split_part(v_envio.chave, '|', 1));
  end if;
  -- o que vale é haver algum envio ativo da conta, seja este registro ou outro do mesmo boleto
  select max(x.enviado_em) into v_data
    from (select e.enviado_em from public.conc_enviados_omie e where e.chave = any (v_chaves) and e.desfeito_em is null
          union all
          select e.enviado_em from public.conc_enviados_omie e where e.barra = v_envio.barra and e.desfeito_em is null) x;
  update public.conc_itens set enviado_em = v_data where chave = any (v_chaves) and enviado_em is distinct from v_data;
  return v_envio;
end $$;
revoke all on function private.conc_itens_marcar_envio() from public, anon, authenticated;

-- O que já está no banco: boleto enviado que aparece em alguma conciliação com outra filial na chave.
update public.conc_itens i
   set enviado_em = p.enviado_em
  from (select a.chave, max(e.enviado_em) as enviado_em
          from public.conc_enviados_omie e
          join public.conc_boletos_atuais a on split_part(a.chave, '|', 1) = split_part(e.chave, '|', 1)
         where e.desfeito_em is null and e.chave like 'DDA%'
         group by a.chave
        having bool_and(a.chave <> e.chave)) p
 where i.chave = p.chave and i.enviado_em is distinct from p.enviado_em;
