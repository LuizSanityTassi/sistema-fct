-- 0234 — Chamado sem unidade deixa de aparecer pela regra "da loja".
-- private.pode_ver_filial(null) responde sim, porque outras tabelas usam a unidade vazia como "vale para todas". Nos
-- chamados, unidade vazia só quer dizer que ela não foi informada. Continuam vendo: quem abriu, o responsável, o setor que
-- atende, TI e administrador. Comentários, anexos e histórico seguem a mesma função.
-- Nenhum dado é alterado. Desfazer: rodar de novo a função e a política da 0045 (com o formato da 0051).

create or replace function private.pode_ver_ticket(t uuid) returns boolean
language sql stable security definer set search_path to 'private', 'public' as $$
  select exists (
    select 1 from public.tickets k where k.id = t and (
      sou_admin()
      or k.solicitante = auth.uid()
      or k.responsavel = auth.uid()
      or (k.categoria = 'rh' and tem_papel('rh'))
      or (k.categoria = 'financeiro' and tem_papel('financeiro'))
      or (k.categoria = 'manutencao' and tem_papel('manutencao'))
      or (k.categoria = 'compras' and tem_papel('compras'))
      or (k.categoria = 'marketing' and tem_papel('marketing'))
      or (k.categoria <> 'rh' and (tem_papel('ti') or (k.branch_id is not null and pode_ver_filial(k.branch_id))))
    )
  );
$$;

alter policy tk_sel on public.tickets using (
  (select private.sou_admin())
  or solicitante = (select auth.uid())
  or responsavel = (select auth.uid())
  or (categoria = 'rh' and (select private.tem_papel('rh')))
  or (categoria = 'financeiro' and (select private.tem_papel('financeiro')))
  or (categoria = 'manutencao' and (select private.tem_papel('manutencao')))
  or (categoria = 'compras' and (select private.tem_papel('compras')))
  or (categoria = 'marketing' and (select private.tem_papel('marketing')))
  or (categoria <> 'rh' and ((select private.tem_papel('ti')) or branch_id = any ((select private.filiais_visiveis())::uuid[])))
);
