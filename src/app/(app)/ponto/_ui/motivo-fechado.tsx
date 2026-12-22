"use client";

import { useState } from "react";
import { Campo } from "@/components/form/campo";
import { Input } from "@/components/ui/input";
import type { EstadoPonto } from "@/lib/ponto/form";

/**
 * Motivo da exceção para mudar um mês fechado. Aparece quando a tela já sabe que o mês está fechado e também quando o banco pede: a
 * saída da madrugada do dia 1º conta no mês anterior, e só ele sabe disso.
 */
export function MotivoFechado({ id, mesFechado = false, estado }: { id: string; mesFechado?: boolean; estado: EstadoPonto }) {
  const erro = estado.erros?.motivo_fechado;
  const [pedido, setPedido] = useState(false);
  if (erro && !pedido) setPedido(true); // continua na tela se a próxima tentativa falhar por outro motivo
  if (!mesFechado && !pedido && !erro) return null;
  return (
    <Campo id={id} label="Motivo da exceção (mês fechado)" obrigatorio erro={erro} dica="Só o administrador muda um mês fechado; o motivo vai para a auditoria.">
      <Input id={id} name="motivo_fechado" maxLength={300} />
    </Campo>
  );
}
