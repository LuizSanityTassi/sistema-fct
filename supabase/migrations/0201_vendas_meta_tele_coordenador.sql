-- Painel de vendas do coordenador igual ao do admin na regional dele (pedido do Luiz, 09/12/2026).
-- A meta da central de televendas da regional (TLV-CRICIUMA = Sul, TLV-LAGES = Serra, TLV-CONCORDIA = Oeste) é a soma
-- das metas dos vendedores da equipe dela (alvo = 'vendedor'), e o coordenador não lia essas linhas: a meta da regional
-- dele saía menor que a do admin. Agora ele lê as metas dos vendedores da central da regional dele. Só troca a regra.

alter policy vmeta_sel on public.vendas_metas using (
  (select private.sou_admin()) or (select private.tem_papel('financeiro'))
  or (alvo = 'filial' and branch_id = any ((select private.filiais_da_coordenacao())::uuid[]))
  or (alvo = 'vendedor' and vendedor_codigo in (
        select v.vendedor_codigo
          from public.vendas_televendas_vendedores v
          join public.branches b on b.cidade = v.equipe and b.codigo like 'TLV-%'
         where b.id = any ((select private.filiais_da_coordenacao())::uuid[])))
  or (alvo = 'filial' and (select private.tem_papel('gerente')) and private.pode_ver_filial(branch_id))
);
