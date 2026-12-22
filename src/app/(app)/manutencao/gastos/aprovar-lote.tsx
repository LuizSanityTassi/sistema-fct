"use client";

import { useActionState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { AvisoSucesso, ErroFormulario } from "@/components/form/campo";
import { Button } from "@/components/ui/button";
import type { EstadoChamado } from "../../chamados/actions";

export const FORM_LOTE = "aprovar-lote";

/** Barra da aba "Não aprovados": as caixas de cada gasto pertencem a este formulário pelo atributo `form`. */
export function AprovarLote({ action }: { action: (prev: EstadoChamado, fd: FormData) => Promise<EstadoChamado> }) {
  const [estado, formAction] = useActionState(action, {});
  return (
    <form id={FORM_LOTE} action={formAction} className="space-y-2 border-b px-4 py-3">
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={(e) => {
            const caixas = [...(e.currentTarget.form?.elements ?? [])].filter((c): c is HTMLInputElement => c instanceof HTMLInputElement && c.name === "gasto");
            const marcar = caixas.some((c) => !c.checked);
            for (const c of caixas) c.checked = marcar;
          }}
        >
          Marcar ou desmarcar todos
        </Button>
        <BotaoSalvar rotuloPendente="Aprovando…">Aprovar marcados</BotaoSalvar>
      </div>
    </form>
  );
}
