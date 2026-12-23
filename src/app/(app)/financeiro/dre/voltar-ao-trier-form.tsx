"use client";

import { useActionState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { AvisoSucesso, ErroFormulario } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Input } from "@/components/ui/input";
import type { EstadoManual } from "./actions";

/** Troca o valor digitado de uma célula pelo do Trier. O motivo é obrigatório e fica no histórico. */
export function VoltarAoTrierForm({ action, campos, valor }: { action: (prev: EstadoManual, fd: FormData) => Promise<EstadoManual>; campos: Record<string, string>; valor: string }) {
  const [estado, enviar] = useActionState(action, {});
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer font-medium underline">Usar o número do Trier</summary>
      <Formulario estado={estado} action={enviar} className="mt-2 space-y-2">
        {Object.entries(campos).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <ErroFormulario mensagem={estado.erro} />
        <AvisoSucesso mensagem={estado.ok} />
        <Input name="motivo" required minLength={5} maxLength={500} placeholder="Motivo" aria-label="Motivo" />
        <BotaoSalvar rotuloPendente="Trocando…">Trocar por {valor}</BotaoSalvar>
      </Formulario>
    </details>
  );
}
