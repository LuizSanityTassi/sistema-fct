-- 0291 — A ficha completa dos equipamentos é só de administrador e TI
--
-- Por quê: a tela do inventário é só de administrador e TI, mas a regra do banco liberava a linha inteira (IP, nome na rede, AnyDesk,
-- valor e observações) e o histórico para quem vê a loja. Loja, RH e financeiro continuam vendo os equipamentos nas fichas da filial
-- e do funcionário pela função equipamentos_resumo (0290), que só traz o que essas telas mostram.
--
-- Efeito na busca rápida (Ctrl+K): equipamento só aparece para quem abre a ficha dele.
-- Aplicar DEPOIS de publicar o código que usa a função: com o código antigo, as duas fichas mostrariam "nenhum equipamento" para quem
-- não é administrador nem TI. Pode rodar de novo. Nenhum dado é alterado.
-- Para desfazer:
--   alter policy ita_sel on public.it_assets using ((select private.sou_admin()) or (select private.tem_papel('ti'))
--     or branch_id = any ((select private.filiais_visiveis())::uuid[]));
--   alter policy itev_sel on public.it_asset_eventos using (exists (select 1 from public.it_assets a where a.id = asset_id
--     and a.branch_id = any ((select private.filiais_visiveis())::uuid[])));

alter policy ita_sel on public.it_assets using ((select private.sou_admin()) or (select private.tem_papel('ti')));
alter policy itev_sel on public.it_asset_eventos using ((select private.sou_admin()) or (select private.tem_papel('ti')));
