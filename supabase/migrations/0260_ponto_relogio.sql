-- 0260 — Relógio de ponto: quem opera, uma marcação por vez, turno da noite e matrícula repetida
--
-- O que muda:
--   1. Quem identifica pessoa e registra ponto pelo relógio é o login do relógio da filial ou quem abre a tela do relógio
--      (administrador, RH, gerente, líder de loja, coordenador ou quem teve a tela liberada), numa filial que enxerga. O banco
--      passa a conferir o mesmo que a tela já confere.
--   2. A marcação guarda como foi feita: `sessao_relogio` (login do relógio ou gestor com o relógio aberto) e `pelo_portal`
--      (verdadeiro quando o servidor do portal gravou; falso quando o aparelho e o IP foram informados por quem chamou). A
--      filial do relógio, no login do relógio, é sempre a do próprio login.
--   3. O PIN repetido ou em sequência é recusado também aqui, não só na tela.
--   4. As marcações da mesma pessoa passam uma de cada vez: duas chamadas juntas não gravam duas, e o PIN errado conta sempre.
--   5. A sugestão da próxima marcação segue o dia de TRABALHO, como o espelho: depois da meia-noite continua no turno aberto (até
--      16 horas do começo dele) e, para quem saiu do turno da noite de manhã, o dia começa do zero.
--   6. Matrícula igual para duas pessoas no mesmo relógio: vão as duas em `repetidas` e a pessoa diz quem é, em vez de o sistema
--      escolher uma. Vale também para o pessoal do escritório, que antes só conseguia pela digital.
--
-- Funciona com o código antigo: as assinaturas de sempre continuam iguais e o conteúdo devolvido só ganha campos. As colunas novas
-- aceitam vazio (marcação antiga ou de ajuste). Pode rodar de novo.
-- Para desfazer: recriar as funções como estavam nas migrações 0142, 0149, 0156 e 0200. As colunas podem ficar.

alter table public.ponto_marcacoes
  add column if not exists sessao_relogio text,
  add column if not exists pelo_portal boolean;
comment on column public.ponto_marcacoes.sessao_relogio is 'Quem estava com o relógio aberto: "relogio" (login do relógio da filial) ou "gestor". Vazio = antes da migração 0260 ou ajuste.';
comment on column public.ponto_marcacoes.pelo_portal is 'Verdadeiro: o servidor do portal gravou e o aparelho e o IP foram lidos por ele. Falso: vieram de quem chamou. Vazio = antes da migração 0260 ou ajuste.';

create or replace function private.ponto_marcacao_imutavel()
 returns trigger
 language plpgsql
 set search_path to 'private', 'public'
as $function$
begin
  if tg_op = 'DELETE' then
    raise exception 'Marcação de ponto não se apaga: anule com motivo.' using errcode = 'P0001';
  end if;
  if (new.employee_id, new.branch_id, new.momento, new.tipo, new.metodo, new.origem, new.nsr, new.dispositivo, new.ip,
      new.latitude, new.longitude, new.precisao_m, new.registrado_por, new.ajuste_id, new.created_at, new.relogio_branch_id,
      new.sessao_relogio, new.pelo_portal) is distinct from
     (old.employee_id, old.branch_id, old.momento, old.tipo, old.metodo, old.origem, old.nsr, old.dispositivo, old.ip,
      old.latitude, old.longitude, old.precisao_m, old.registrado_por, old.ajuste_id, old.created_at, old.relogio_branch_id,
      old.sessao_relogio, old.pelo_portal)
     or (old.anulada and not new.anulada) then
    raise exception 'Marcação de ponto não se altera: anule e registre outra (pedido de ajuste).' using errcode = 'P0001';
  end if;
  return new;
end $function$;

-- ---------------------------------------------------------------------------------------------- quem opera o relógio
-- A mesma regra da tela /ponto/relogio em src/lib/nav.ts (papéis e tela liberada), numa filial que a pessoa enxerga.
create or replace function private.ponto_abre_relogio(p_branch uuid)
 returns boolean language sql stable security definer set search_path = '' as $$
  select private.relogio_da_filial(p_branch)
      or (p_branch is not null and private.pode_ver_filial(p_branch)
          and (private.sou_admin()
               or private.tem_papel('rh', 'gerente', 'coordenador')
               or exists (select 1 from public.acesso_telas t where t.user_id = auth.uid() and t.rota = '/ponto/relogio')));
$$;
revoke all on function private.ponto_abre_relogio(uuid) from public, anon, authenticated;

-- O relógio atende quem é da filial dele e o pessoal do escritório. Sem a filial do relógio (tela antiga aberta), vale a da pessoa.
create or replace function private.ponto_relogio_atende(p_func_branch uuid, p_relogio_branch uuid)
 returns boolean language sql stable security definer set search_path to 'private', 'public' as $$
  select private.ponto_abre_relogio(coalesce(p_relogio_branch, p_func_branch))
     and (p_relogio_branch is null or p_relogio_branch = p_func_branch or private.ponto_livre(p_func_branch));
$$;

-- ------------------------------------------------------------------------------------------------- dia de trabalho
-- Turno e dia de trabalho de cada marcação válida, com a regra do espelho (agruparPorDia em src/lib/ponto/calculo.ts): o que não é
-- entrada continua no turno aberto até 16 horas depois do começo dele, mesmo passando da meia-noite.
-- `p_sem` tira uma marcação da conta e `p_mais_*` põe outra: serve para saber que dia muda antes de gravar um ajuste.
create or replace function private.ponto_turnos(p_employee uuid, p_de timestamptz, p_ate timestamptz,
  p_sem uuid default null, p_mais_momento timestamptz default null, p_mais_tipo text default null)
 returns table (momento timestamptz, tipo text, dia date, inicio timestamptz)
 language plpgsql stable security definer set search_path = '' as $$
declare
  v_ultimo text;
begin
  for momento, tipo in
    select x.momento, x.tipo
      from (select m.momento, m.tipo from public.ponto_marcacoes m
             where m.employee_id = p_employee and not m.anulada and m.id is distinct from p_sem and m.momento >= p_de and m.momento <= p_ate
            union all
            select p_mais_momento, p_mais_tipo where p_mais_momento is not null) x
     order by x.momento
  loop
    if inicio is null or tipo = 'entrada' or v_ultimo in ('saida', 'saida_extra')
       or date_trunc('minute', momento) - date_trunc('minute', inicio) > interval '16 hours' then
      inicio := momento;
      dia := (momento at time zone 'America/Sao_Paulo')::date;
    end if;
    v_ultimo := tipo;
    return next;
  end loop;
end $$;
revoke all on function private.ponto_turnos(uuid, timestamptz, timestamptz, uuid, timestamptz, text) from public, anon, authenticated;

-- O dia de trabalho em que a pessoa está, quantas marcações normais já fez nele e a última (de hoje ou do turno aberto).
create or replace function private.ponto_dia_corrente(p_employee uuid, p_agora timestamptz default now(),
  out dia date, out qtd integer, out ultimo_tipo text, out ultimo_momento timestamptz)
 language plpgsql stable security definer set search_path = '' as $$
declare
  u record;
  v_aberto boolean;
begin
  dia := (p_agora at time zone 'America/Sao_Paulo')::date;
  qtd := 0;
  select t.* into u from private.ponto_turnos(p_employee, p_agora - interval '3 days', p_agora) t order by t.momento desc limit 1;
  if not found then return; end if;
  v_aberto := u.tipo not in ('saida', 'saida_extra') and date_trunc('minute', p_agora) - date_trunc('minute', u.inicio) <= interval '16 hours';
  if v_aberto or (u.momento at time zone 'America/Sao_Paulo')::date = dia then
    ultimo_tipo := u.tipo;
    ultimo_momento := u.momento;
  end if;
  if v_aberto then dia := u.dia; end if;
  select count(*) into qtd from private.ponto_turnos(p_employee, p_agora - interval '3 days', p_agora) t
   where t.dia = ponto_dia_corrente.dia and t.tipo in ('entrada', 'intervalo_inicio', 'intervalo_fim', 'saida');
end $$;
revoke all on function private.ponto_dia_corrente(uuid, timestamptz) from public, anon, authenticated;

create or replace function private.ponto_tipo_valido(p_employee uuid, p_tipo text)
 returns text
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  seq constant text[] := array['entrada', 'intervalo_inicio', 'intervalo_fim', 'saida'];
  v record;
begin
  if p_tipo = any (seq) then return p_tipo; end if;
  select * into v from private.ponto_dia_corrente(p_employee);
  if coalesce(p_tipo, '') = '' then return seq[(v.qtd % 4) + 1]; end if;
  if p_tipo = 'saida_extra' then
    if not private.ponto_em_extra(p_employee) then
      raise exception 'A saída extra só vale depois de uma entrada extra.' using errcode = 'P0001';
    end if;
    return p_tipo;
  end if;
  if p_tipo = 'entrada_extra' then
    if private.ponto_extras_disponiveis(p_employee) = 0 then
      raise exception 'Entrada extra não liberada para hoje. Peça ao coordenador da sua regional.' using errcode = 'P0001';
    end if;
    if v.ultimo_tipo in ('entrada', 'intervalo_fim', 'entrada_extra') then
      raise exception 'Registre a saída antes da entrada extra.' using errcode = 'P0001';
    end if;
    return p_tipo;
  end if;
  raise exception 'Tipo de marcação inválido.' using errcode = 'P0001';
end $function$;

-- ------------------------------------------------------------------------------------------- identificar no relógio
-- O que o relógio mostra de uma pessoa.
create or replace function private.ponto_pessoa_no_relogio(p_employee uuid)
 returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'id', e.id, 'nome', e.nome,
           'tem_pin', exists (select 1 from public.ponto_pins p where p.employee_id = e.id),
           'tem_digital', exists (select 1 from public.ponto_digitais d where d.employee_id = e.id),
           'extra_liberada', private.ponto_extras_disponiveis(e.id) > 0,
           'em_extra', private.ponto_em_extra(e.id),
           'qtd_hoje', a.qtd,
           'ultima', case when a.ultimo_tipo is not null then jsonb_build_object('tipo', a.ultimo_tipo, 'momento', a.ultimo_momento) end)
    from public.employees e
   cross join lateral private.ponto_dia_corrente(e.id) a
   where e.id = p_employee;
$$;
revoke all on function private.ponto_pessoa_no_relogio(uuid) from public, anon, authenticated;

create or replace function public.ponto_relogio_identificar(p_branch uuid, p_matricula text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_matricula text := btrim(coalesce(p_matricula, ''));
  v_ids uuid[];
  v_pessoas jsonb;
begin
  if v_matricula = '' or not private.ponto_abre_relogio(p_branch) then return null; end if;
  -- quem é desta filial vem primeiro; o pessoal do escritório só entra quando a matrícula não é de ninguém daqui
  select array_agg(e.id order by e.nome, e.id) into v_ids from public.employees e
   where e.status <> 'desligado' and btrim(e.matricula) = v_matricula and e.ponto_filial_id = p_branch;
  if v_ids is null then
    select array_agg(e.id order by e.nome, e.id) into v_ids from public.employees e
     where e.status <> 'desligado' and btrim(e.matricula) = v_matricula and private.ponto_livre(e.ponto_filial_id);
  end if;
  if v_ids is null then return null; end if;
  if cardinality(v_ids) = 1 then return private.ponto_pessoa_no_relogio(v_ids[1]); end if;
  select jsonb_agg(private.ponto_pessoa_no_relogio(x.id) order by x.n) into v_pessoas from unnest(v_ids) with ordinality x (id, n);
  return (v_pessoas -> 0) || jsonb_build_object('repetidas', v_pessoas);
end $function$;

create or replace function public.ponto_digital_identificar(p_desafio uuid, p_employee uuid, p_dedo smallint, p_assinatura text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  d record;
  v_chave text;
  v_segredo text;
begin
  if auth.uid() is null then raise exception 'Entre no sistema para registrar o ponto.' using errcode = 'P0001'; end if;
  select x.id, x.employee_id, x.leitor_id, x.nonce, x.expira, x.usado_em, l.ativo, l.branch_id, l.segredo_cifrado into d
    from public.ponto_digital_desafios x join public.ponto_leitores l on l.id = x.leitor_id
   where x.id = p_desafio for update of x;
  if d.id is null or d.usado_em is not null or d.expira < now() or d.employee_id is not null then
    raise exception 'A leitura da digital venceu. Coloque o dedo de novo.' using errcode = 'P0001';
  end if;
  if not private.ponto_abre_relogio(d.branch_id) then
    raise exception 'Este relógio não atende a filial do leitor.' using errcode = 'P0001';
  end if;
  if not d.ativo or d.segredo_cifrado is null then
    raise exception 'O leitor deste computador foi desativado. Use a matrícula e o PIN.' using errcode = 'P0001';
  end if;

  select decrypted_secret into v_chave from vault.decrypted_secrets where name = 'ponto_digital_chave';
  v_segredo := pgp_sym_decrypt(d.segredo_cifrado, v_chave);
  if lower(coalesce(p_assinatura, '')) <> encode(hmac(d.id::text || '|' || d.nonce || '|' || p_employee::text || '|' || p_dedo::text, v_segredo, 'sha256'), 'hex')
     or not exists (select 1 from public.ponto_digitais x join public.employees e on e.id = x.employee_id
                     where x.employee_id = p_employee and x.dedo = p_dedo and e.status <> 'desligado'
                       and (e.ponto_filial_id = d.branch_id or private.ponto_livre(e.ponto_filial_id))) then
    update public.ponto_digital_desafios set usado_em = now() where id = d.id;
    insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_novo)
    values (auth.uid(), 'editar', 'ponto_digital_desafios', d.id, jsonb_build_object('employee_id', p_employee, 'digital', 'assinatura recusada'));
    return jsonb_build_object('erro', 'Não foi possível confirmar a digital. Tente de novo ou use a matrícula e o PIN.');
  end if;
  update public.ponto_digital_desafios set employee_id = p_employee where id = d.id;
  return private.ponto_pessoa_no_relogio(p_employee);
end $function$;

create or replace function public.ponto_digital_iniciar_filial(p_branch uuid, p_leitor uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  v_leitor record;
  v_chave text;
  v_segredo text;
  v_desafio uuid := gen_random_uuid();
  v_nonce text := encode(gen_random_bytes(16), 'hex');
  v_digitais jsonb;
begin
  if auth.uid() is null then raise exception 'Entre no sistema para registrar o ponto.' using errcode = 'P0001'; end if;
  if not private.ponto_abre_relogio(p_branch) then
    raise exception 'Este relógio não atende esta filial.' using errcode = 'P0001';
  end if;
  select id, branch_id, segredo_cifrado into v_leitor from public.ponto_leitores where id = p_leitor and ativo and segredo_cifrado is not null;
  if v_leitor.id is null or v_leitor.branch_id <> p_branch then
    raise exception 'O leitor deste computador não está ativado para esta filial.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.ponto_digital_desafios d where d.leitor_id = v_leitor.id and d.criado_em > now() - interval '15 minutes') >= 120 then
    raise exception 'Muitas tentativas com a digital. Espere alguns minutos ou use a matrícula e o PIN.' using errcode = 'P0001';
  end if;
  delete from public.ponto_digital_desafios where expira < now() - interval '1 day';

  select decrypted_secret into v_chave from vault.decrypted_secrets where name = 'ponto_digital_chave';
  v_segredo := pgp_sym_decrypt(v_leitor.segredo_cifrado, v_chave);
  select jsonb_agg(jsonb_build_object(
           'employee', d.employee_id,
           'dedo', d.dedo,
           'iv', translate(encode(x.iv, 'base64'), E'\n', ''),
           'cifra', translate(encode(encrypt_iv(
              convert_to(pgp_sym_decrypt(d.template_cifrado, v_chave), 'UTF8'),
              digest(v_segredo || ':' || v_desafio::text || ':' || d.employee_id::text || ':' || d.dedo::text, 'sha256'),
              x.iv, 'aes-cbc/pad:pkcs'), 'base64'), E'\n', '')))
    into v_digitais
    from public.ponto_digitais d
    join public.employees e on e.id = d.employee_id
   cross join lateral (select gen_random_bytes(16) as iv where d.dedo is not null) x
   where (e.ponto_filial_id = p_branch or private.ponto_livre(e.ponto_filial_id)) and e.status <> 'desligado';
  if v_digitais is null then raise exception 'Nenhuma digital cadastrada nesta filial.' using errcode = 'P0001'; end if;

  insert into public.ponto_digital_desafios (id, leitor_id, nonce, expira)
  values (v_desafio, v_leitor.id, v_nonce, now() + interval '3 minutes');
  return jsonb_build_object('desafio', v_desafio, 'nonce', v_nonce, 'digitais', v_digitais);
end $function$;

-- ------------------------------------------------------------------------------------------------------- registrar
-- Uma marcação de cada vez por pessoa: quem chega junto espera a anterior terminar e enxerga o que ela gravou.
create or replace function private.ponto_vez(p_employee uuid)
 returns void language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('ponto:' || p_employee::text, 0));
$$;
revoke all on function private.ponto_vez(uuid) from public, anon, authenticated;

-- O servidor do portal grava em nome de quem está com o relógio aberto (ponto_registrar_servidor, no fim deste arquivo).
create or replace function private.ponto_pelo_portal()
 returns boolean language sql stable set search_path = '' as $$
  select coalesce(current_setting('ponto.pelo_portal', true), '') = 'sim';
$$;
revoke all on function private.ponto_pelo_portal() from public, anon, authenticated;

create or replace function private.ponto_em_nome_de(p_usuario uuid)
 returns void language plpgsql volatile set search_path = '' as $$
begin
  if p_usuario is null then raise exception 'Entre no sistema para registrar o ponto.' using errcode = 'P0001'; end if;
  perform set_config('request.jwt.claim.sub', p_usuario::text, true),
          set_config('request.jwt.claims', jsonb_build_object('sub', p_usuario, 'role', 'authenticated')::text, true),
          set_config('ponto.pelo_portal', 'sim', true);
end $$;
revoke all on function private.ponto_em_nome_de(uuid) from public, anon, authenticated;

create or replace function public.ponto_registrar(p_employee uuid, p_tipo text, p_metodo text, p_pin text, p_dispositivo text, p_ip text,
  p_latitude numeric, p_longitude numeric, p_precisao numeric, p_branch uuid default null::uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  eu uuid := auth.uid();
  v_do_relogio boolean;
  v_relogio uuid;
  e record;
  pin record;
  ultima timestamptz;
  tipo text;
  nova public.ponto_marcacoes;
begin
  if eu is null then raise exception 'Entre no sistema para registrar o ponto.' using errcode = 'P0001'; end if;
  if p_metodo is distinct from 'relogio_pin' then
    raise exception 'O ponto é registrado só no relógio da loja, com a matrícula e o PIN.' using errcode = 'P0001';
  end if;
  select id, nome, ponto_filial_id as branch_id, status into e from public.employees where id = p_employee;
  if e.id is null or e.status = 'desligado' then raise exception 'Funcionário não encontrado ou desligado.' using errcode = 'P0001'; end if;

  select p.papel = 'relogio', case when p.papel = 'relogio' then p.branch_id else p_branch end into v_do_relogio, v_relogio
    from public.profiles p where p.id = eu;
  if not private.ponto_relogio_atende(e.branch_id, v_relogio) then raise exception 'Este relógio não atende a filial do funcionário.' using errcode = 'P0001'; end if;
  perform private.ponto_vez(e.id);
  select * into pin from public.ponto_pins where employee_id = e.id;
  if pin.employee_id is null then raise exception 'Funcionário sem PIN cadastrado. Peça ao gestor para cadastrar.' using errcode = 'P0001'; end if;
  if pin.bloqueado_ate is not null and pin.bloqueado_ate > now() then
    raise exception 'PIN bloqueado por tentativas erradas. Tente de novo às %.', to_char(pin.bloqueado_ate at time zone 'America/Sao_Paulo', 'HH24:MI') using errcode = 'P0001';
  end if;
  if p_pin is null or crypt(p_pin, pin.pin_hash) <> pin.pin_hash then
    update public.ponto_pins set tentativas = tentativas + 1,
           bloqueado_ate = case when tentativas + 1 >= 5 then now() + interval '15 minutes' end
     where employee_id = e.id;
    return jsonb_build_object('erro', case when pin.tentativas + 1 >= 5 then 'PIN incorreto. Bloqueado por 15 minutos.'
                                            else 'PIN incorreto. Restam ' || (4 - pin.tentativas) || ' tentativa(s).' end);
  end if;
  update public.ponto_pins set tentativas = 0, bloqueado_ate = null where employee_id = e.id and (tentativas > 0 or bloqueado_ate is not null);

  select max(momento) into ultima from public.ponto_marcacoes where employee_id = e.id and not anulada;
  if ultima is not null and now() - ultima < interval '1 minute' then
    raise exception 'Marcação repetida: a última foi há menos de 1 minuto.' using errcode = 'P0001';
  end if;
  tipo := private.ponto_tipo_valido(e.id, p_tipo);

  insert into public.ponto_marcacoes (employee_id, branch_id, momento, tipo, metodo, origem, dispositivo, ip, latitude, longitude, precisao_m,
                                      registrado_por, relogio_branch_id, sessao_relogio, pelo_portal)
  values (e.id, e.branch_id, now(), tipo, p_metodo, 'registro', left(p_dispositivo, 300), left(p_ip, 64), p_latitude, p_longitude, p_precisao,
          eu, v_relogio, case when v_do_relogio then 'relogio' else 'gestor' end, private.ponto_pelo_portal())
  returning * into nova;
  return jsonb_build_object('id', nova.id, 'nsr', nova.nsr, 'momento', nova.momento, 'tipo', nova.tipo, 'funcionario', e.nome);
end $function$;

create or replace function public.ponto_registrar_digital(p_desafio uuid, p_dedo smallint, p_assinatura text, p_tipo text, p_dispositivo text, p_ip text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  eu uuid := auth.uid();
  d record;
  e record;
  v_chave text;
  v_segredo text;
  ultima timestamptz;
  tipo text;
  nova public.ponto_marcacoes;
begin
  if eu is null then raise exception 'Entre no sistema para registrar o ponto.' using errcode = 'P0001'; end if;
  select x.id, x.employee_id, x.leitor_id, x.nonce, x.expira, x.usado_em, l.ativo, l.segredo_cifrado, l.branch_id as leitor_branch into d
    from public.ponto_digital_desafios x join public.ponto_leitores l on l.id = x.leitor_id
   where x.id = p_desafio for update of x;
  if d.id is null or d.employee_id is null or d.usado_em is not null or d.expira < now() then
    raise exception 'A leitura da digital venceu. Coloque o dedo de novo.' using errcode = 'P0001';
  end if;
  select id, nome, ponto_filial_id as branch_id, status into e from public.employees where id = d.employee_id;
  if e.id is null or e.status = 'desligado' then raise exception 'Funcionário não encontrado ou desligado.' using errcode = 'P0001'; end if;
  if not private.ponto_relogio_atende(e.branch_id, d.leitor_branch) then
    raise exception 'Este relógio não atende a filial do funcionário.' using errcode = 'P0001';
  end if;
  if not d.ativo or d.segredo_cifrado is null then
    raise exception 'O leitor deste computador foi desativado. Use a matrícula e o PIN.' using errcode = 'P0001';
  end if;

  select decrypted_secret into v_chave from vault.decrypted_secrets where name = 'ponto_digital_chave';
  v_segredo := pgp_sym_decrypt(d.segredo_cifrado, v_chave);
  update public.ponto_digital_desafios set usado_em = now() where id = d.id;
  if lower(coalesce(p_assinatura, '')) <> encode(hmac(d.id::text || '|' || d.nonce || '|' || e.id::text || '|' || p_dedo::text, v_segredo, 'sha256'), 'hex')
     or not exists (select 1 from public.ponto_digitais x where x.employee_id = e.id and x.dedo = p_dedo) then
    insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_novo)
    values (eu, 'editar', 'ponto_digital_desafios', d.id, jsonb_build_object('employee_id', e.id, 'digital', 'assinatura recusada'));
    return jsonb_build_object('erro', 'Não foi possível confirmar a digital. Tente de novo ou use a matrícula e o PIN.');
  end if;
  update public.ponto_leitores set ultimo_uso = now() where id = d.leitor_id;

  perform private.ponto_vez(e.id);
  select max(momento) into ultima from public.ponto_marcacoes where employee_id = e.id and not anulada;
  if ultima is not null and now() - ultima < interval '1 minute' then
    raise exception 'Marcação repetida: a última foi há menos de 1 minuto.' using errcode = 'P0001';
  end if;
  tipo := private.ponto_tipo_valido(e.id, p_tipo);

  insert into public.ponto_marcacoes (employee_id, branch_id, momento, tipo, metodo, origem, dispositivo, ip, registrado_por, relogio_branch_id,
                                      sessao_relogio, pelo_portal)
  values (e.id, e.branch_id, now(), tipo, 'biometria', 'registro', left(p_dispositivo, 300), left(p_ip, 64), eu, d.leitor_branch,
          case when private.relogio_da_filial(d.leitor_branch) then 'relogio' else 'gestor' end, private.ponto_pelo_portal())
  returning * into nova;
  return jsonb_build_object('id', nova.id, 'nsr', nova.nsr, 'momento', nova.momento, 'tipo', nova.tipo, 'funcionario', e.nome);
end $function$;

-- ------------------------------------------------------------------------------------------ pelo servidor do portal
-- Só a chave de serviço chama: é assim que o banco sabe que o aparelho e o IP foram lidos pelo servidor. As regras são as mesmas de
-- quem está com o relógio aberto (p_usuario).
create or replace function public.ponto_registrar_servidor(p_usuario uuid, p_employee uuid, p_tipo text, p_pin text, p_dispositivo text, p_ip text, p_branch uuid)
 returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.ponto_em_nome_de(p_usuario);
  return public.ponto_registrar(p_employee, p_tipo, 'relogio_pin', p_pin, p_dispositivo, p_ip, null, null, null, p_branch);
end $$;
revoke all on function public.ponto_registrar_servidor(uuid, uuid, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.ponto_registrar_servidor(uuid, uuid, text, text, text, text, uuid) to service_role;

create or replace function public.ponto_registrar_digital_servidor(p_usuario uuid, p_desafio uuid, p_dedo smallint, p_assinatura text, p_tipo text, p_dispositivo text, p_ip text)
 returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.ponto_em_nome_de(p_usuario);
  return public.ponto_registrar_digital(p_desafio, p_dedo, p_assinatura, p_tipo, p_dispositivo, p_ip);
end $$;
revoke all on function public.ponto_registrar_digital_servidor(uuid, uuid, smallint, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ponto_registrar_digital_servidor(uuid, uuid, smallint, text, text, text, text) to service_role;

-- ------------------------------------------------------------------------------------------------------------- PIN
-- A mesma recusa da tela (definirPin em src/app/(app)/ponto/equipe/actions.ts). Quem já tem um PIN assim continua com ele.
create or replace function public.ponto_definir_pin(p_employee uuid, p_pin text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
begin
  if auth.uid() is null or not (p_employee = private.meu_employee() or private.gere_ponto_func(p_employee)) then
    raise exception 'Sem permissão para definir o PIN deste funcionário.' using errcode = 'P0001';
  end if;
  if coalesce(p_pin, '') !~ '^\d{4,6}$' then raise exception 'O PIN tem de ter de 4 a 6 números.' using errcode = 'P0001'; end if;
  if p_pin ~ '^(\d)\1+$' or strpos('0123456789', p_pin) > 0 or strpos('9876543210', p_pin) > 0 then
    raise exception 'PIN fácil demais (repetido ou em sequência). Escolha outro.' using errcode = 'P0001';
  end if;
  insert into public.ponto_pins (employee_id, pin_hash, definido_por, definido_em, tentativas, bloqueado_ate)
  values (p_employee, crypt(p_pin, gen_salt('bf', 8)), auth.uid(), now(), 0, null)
  on conflict (employee_id) do update set pin_hash = excluded.pin_hash, definido_por = excluded.definido_por, definido_em = now(), tentativas = 0, bloqueado_ate = null;
  insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_novo)
  values (auth.uid(), 'editar', 'ponto_pins', p_employee, jsonb_build_object('pin', 'definido'));
end $function$;
