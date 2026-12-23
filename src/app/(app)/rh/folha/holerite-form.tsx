"use client";

import { useActionState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { AvisoSucesso, Campo, ErroFormulario } from "@/components/form/campo";
import { CampoArquivo } from "@/components/form/campo-arquivo";
import { Formulario } from "@/components/form/formulario";
import { DOCUMENTO } from "@/lib/arquivos/regras";
import type { EstadoFolha } from "./actions";

type Props = { action: (prev: EstadoFolha, fd: FormData) => Promise<EstadoFolha>; temHolerite: boolean };

export function HoleriteForm({ action, temHolerite }: Props) {
  const [estado, formAction] = useActionState(action, {});
  return (
    <Formulario estado={estado} action={formAction} noValidate className="space-y-3">
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      <Campo id="holerite-arquivo" label={temHolerite ? "Substituir holerite" : "Anexar holerite"} erro={estado.erros?.arquivo}>
        <CampoArquivo id="holerite-arquivo" name="arquivo" regra={DOCUMENTO} />
      </Campo>
      <BotaoSalvar rotuloPendente="Enviando…">Enviar</BotaoSalvar>
    </Formulario>
  );
}
