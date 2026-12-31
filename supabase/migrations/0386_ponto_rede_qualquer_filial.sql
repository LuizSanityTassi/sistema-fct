-- 0386 — Todo mundo bate o ponto no relógio de qualquer filial (pedido de 30/12/2026).
-- Liga em todas as unidades ativas a opção que a 0149 criou para o escritório. Nenhuma função muda: a digital (ou o PIN) é cadastrada
-- uma vez, a marcação continua contando na filial do ponto da pessoa e relogio_branch_id guarda onde ela bateu.
-- Unidade nova já nasce ligada pela tela de cadastro. Para tirar uma filial, desmarque a opção no cadastro dela.
-- Desfazer: update public.branches set ponto_qualquer_filial = false where codigo not in ('ADM', 'F016');

update public.branches set ponto_qualquer_filial = true where ativo and not ponto_qualquer_filial;

comment on column public.branches.ponto_qualquer_filial is 'Os funcionários desta unidade batem o ponto no relógio de qualquer filial (desde a 0386, ligado em toda a rede).';
