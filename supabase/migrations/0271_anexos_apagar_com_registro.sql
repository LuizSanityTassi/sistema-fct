-- 0271 — O anexo que a loja enviou só é apagado com registro de quem apagou
--
-- O que passa a valer para os arquivos de sangria, de comprovante de venda e de justificativa de quebra:
--   1. O arquivo só sai do Storage depois que o registro dele sai da tabela, para todos (inclusive administrador e RH). Quem pode tirar
--      o registro é a tabela que diz, então as duas regras ficam iguais e não sobra registro apontando para arquivo que não existe.
--      Arquivo que ainda não foi registrado continua podendo sair: é a limpeza do envio que falhou no meio.
--   2. Apagar o anexo de uma sangria ou de um comprovante de venda fica na auditoria, com quem apagou e o que era.
--   3. Quem pode apagar NÃO muda. O recurso anexo_so_quem_enviou (Administração → Recursos) entra desligado; ligado, só quem enviou, o
--      financeiro e o administrador tiram o anexo de sangria e de comprovante de venda, como já é na quebra de caixa.
--
-- Funciona com o código de antes e com o novo: nenhuma tela apaga anexo de sangria nem de comprovante, e a da quebra já tira primeiro o
-- registro. Precisa da 0232 (recursos). Pode rodar de novo.
-- Para desfazer: drop policy anexo_registrado_fica on storage.objects; drop trigger anexo_apagado_auditar on public.sangria_anexos; drop
-- trigger anexo_apagado_auditar on public.venda_comprovante_anexos; e recriar sanx_del (0048) e vcpa_del (0164). As funções podem ficar.

create or replace function private.anexo_registrado(p_caminho text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.sangria_anexos a where a.storage_path = p_caminho)
      or exists (select 1 from public.venda_comprovante_anexos a where a.storage_path = p_caminho)
      or exists (select 1 from public.caixa_anexos a where a.storage_path = p_caminho);
$$;
comment on function private.anexo_registrado(text) is 'O arquivo do bucket documentos está registrado como anexo de sangria, de comprovante de venda ou de quebra?';
revoke all on function private.anexo_registrado(text) from public, anon;
grant execute on function private.anexo_registrado(text) to authenticated, service_role;

-- restritiva: soma-se às permissões que já existem em vez de trocar cada uma
drop policy if exists anexo_registrado_fica on storage.objects;
create policy anexo_registrado_fica on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'documentos' or not private.anexo_registrado(name));

create or replace function private.auditar_anexo_apagado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_anterior)
  values ((select auth.uid()), 'excluir', tg_table_name, old.id, to_jsonb(old) - 'id');
  return old;
end $$;
revoke all on function private.auditar_anexo_apagado() from public, anon, authenticated;

create or replace trigger anexo_apagado_auditar after delete on public.sangria_anexos
  for each row execute function private.auditar_anexo_apagado();
create or replace trigger anexo_apagado_auditar after delete on public.venda_comprovante_anexos
  for each row execute function private.auditar_anexo_apagado();

drop policy if exists sanx_del on public.sangria_anexos;
create policy sanx_del on public.sangria_anexos for delete to authenticated
  using (
    private.pode_anexar_sangria(sangria_id)
    and (enviado_por = (select auth.uid()) or (select private.sou_admin()) or (select private.tem_papel('financeiro'))
         or not (select private.recurso_ligado('anexo_so_quem_enviou')))
  );

drop policy if exists vcpa_del on public.venda_comprovante_anexos;
create policy vcpa_del on public.venda_comprovante_anexos for delete to authenticated
  using (
    private.pode_anexar_comprovante(comprovante_id)
    and (enviado_por = (select auth.uid()) or (select private.sou_admin()) or (select private.tem_papel('financeiro'))
         or not (select private.recurso_ligado('anexo_so_quem_enviou')))
  );
