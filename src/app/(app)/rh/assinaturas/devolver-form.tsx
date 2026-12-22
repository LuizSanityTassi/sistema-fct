"use client";

import { useActionState } from "react";
import { Upload } from "lucide-react";
import { AvisoSucesso, ErroFormulario } from "@/components/form/campo";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { CampoArquivo } from "@/components/form/campo-arquivo";
import { Formulario } from "@/components/form/formulario";
import { DOCUMENTO } from "@/lib/arquivos/regras";
import type { EstadoArquivo } from "../documentos/actions";

type Props = { action: (prev: EstadoArquivo, fd: FormData) => Promise<EstadoArquivo>; nome: string };

/** Depois que o funcionário assina: envia o arquivo assinado (PDF ou foto). */
export function DevolverForm({ action, nome }: Props) {
  const [estado, formAction] = useActionState(action, {});
  return (
    <Formulario estado={estado} action={formAction} className="space-y-2">
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <CampoArquivo name="arquivo" regra={DOCUMENTO} required aria-label={`Documento assinado: ${nome}`} className="w-full sm:w-64" />
        <BotaoSalvar rotuloPendente="Enviando…">
          <Upload data-icon="inline-start" /> Devolver assinado
        </BotaoSalvar>
      </div>
    </Formulario>
  );
}
