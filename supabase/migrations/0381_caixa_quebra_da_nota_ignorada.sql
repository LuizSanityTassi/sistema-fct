-- A quebra de caixa gerada pela nota lançada errada (ver 0380) também sai do portal (pedido do TI em 23/12/2026).
-- F009, 11/12/2026, caixa 6207: R$ 21.234,36 em dinheiro que nunca existiu.
-- A linha fica guardada em private.vendas_notas_ignoradas_bkp; o gatilho impede que o robô do caixa a grave de novo.
-- Para desfazer: update private.vendas_notas_ignoradas set numero_caixa = null; e devolver a linha guardada.

alter table private.vendas_notas_ignoradas add column numero_caixa integer;
update private.vendas_notas_ignoradas set numero_caixa = 6207 where cod_venda = 5086463;

create function private.nota_ignorada_caixa() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.vendas_notas_ignoradas n
              where n.ativo and n.branch_id = new.branch_id and n.data = new.dia and n.numero_caixa = new.numero_caixa and abs(new.diferenca) = n.venda) then
    return null;
  end if;
  return new;
end $$;

create trigger nota_ignorada before insert on public.caixa_diferencas for each row execute function private.nota_ignorada_caixa();

insert into private.vendas_notas_ignoradas_bkp (cod_venda, tabela, linha)
select n.cod_venda, 'caixa_diferencas', to_jsonb(c)
  from public.caixa_diferencas c
  join private.vendas_notas_ignoradas n on n.branch_id = c.branch_id and n.data = c.dia and n.numero_caixa = c.numero_caixa and abs(c.diferenca) = n.venda;

delete from public.caixa_diferencas c
 using private.vendas_notas_ignoradas n
 where n.branch_id = c.branch_id and n.data = c.dia and n.numero_caixa = c.numero_caixa and abs(c.diferenca) = n.venda;
