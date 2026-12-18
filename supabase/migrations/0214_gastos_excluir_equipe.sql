-- 0214 — Excluir gasto de chamado de manutenção só pelo subcargo Equipe de manutenção (pedido do Luiz em 17/12/2026).
-- Antes (0210), admin e papel Manutenção também excluíam. Agora a mesma regra de aprovar vale para excluir:
-- profiles.equipe_manutencao (private.sou_equipe_manutencao, da 0212). A regra fica no banco, então vale também para
-- chamada direta à API. Só troca a policy de DELETE; ler, lançar e editar continuam como estão.

drop policy if exists tg_del on public.ticket_gastos;
create policy tg_del on public.ticket_gastos for delete to authenticated
  using (private.sou_equipe_manutencao() and private.pode_gerir_gasto(ticket_id));
