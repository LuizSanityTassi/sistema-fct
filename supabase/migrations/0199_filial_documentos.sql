-- 0199 — Alvarás e licenças das filiais (pedido do Luiz em 09/12/2026, planilha "CONTROLE ALVARÁS CRF FILIAIS").
-- Um registro por filial e documento: Alvará Sanitário, Alvará de Funcionamento, CRF, Bombeiros e AFE.
-- O "andamento" é o que o controle informa (emitido, em andamento, protocolado, desatualizado, sem documento);
-- vencido / vencendo sai da data de vencimento, na tela. Todos que abrem Filiais veem; só o administrador altera.

create table public.filial_documentos (
  id            uuid primary key default gen_random_uuid(),
  branch_id     uuid not null references public.branches(id) on delete cascade,
  tipo          text not null check (tipo in ('alvara_sanitario', 'alvara_funcionamento', 'crf', 'bombeiros', 'afe')),
  andamento     text not null default 'emitido'
                check (andamento in ('emitido', 'em_andamento', 'protocolado', 'desatualizado', 'sem_documento')),
  numero        text check (char_length(numero) <= 60),
  emissao       date,
  vencimento    date,
  observacao    text check (char_length(observacao) <= 500),
  anexo_path    text check (anexo_path is null or anexo_path like 'filial-documentos/%'),
  anexo_nome    text check (char_length(anexo_nome) <= 200),
  atualizado_por uuid references public.profiles(id) on delete set null,
  atualizado_em timestamptz not null default now(),
  criado_em     timestamptz not null default now(),
  unique (branch_id, tipo)
);

create index filial_documentos_vencimento_idx on public.filial_documentos (vencimento) where vencimento is not null;

alter table public.filial_documentos enable row level security;

create policy fdoc_sel on public.filial_documentos for select to authenticated using (true);
create policy fdoc_ins on public.filial_documentos for insert to authenticated with check ((select private.sou_admin()));
create policy fdoc_upd on public.filial_documentos for update to authenticated using ((select private.sou_admin())) with check ((select private.sou_admin()));
create policy fdoc_del on public.filial_documentos for delete to authenticated using ((select private.sou_admin()));

-- arquivo do documento (PDF/foto do alvará): documentos/filial-documentos/<branch_id>/<uuid>-<nome>
create policy filial_documentos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos' and (storage.foldername(name))[1] = 'filial-documentos' and (select private.sou_admin()));
create policy filial_documentos_select on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = 'filial-documentos');
create policy filial_documentos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = 'filial-documentos' and (select private.sou_admin()));
