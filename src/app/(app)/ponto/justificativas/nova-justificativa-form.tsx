"use client";

import { useActionState, useState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { Campo, ErroFormulario } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Input } from "@/components/ui/input";
import type { EstadoPonto } from "@/lib/ponto/form";
import { MOTIVO_JUSTIFICATIVA_LABEL, MOTIVOS_COM_COMPROVANTE, MOTIVOS_JUSTIFICATIVA, type MotivoJustificativa } from "@/lib/ponto/justificativas";
import { ACCEPT_ARQUIVO } from "@/lib/rh/arquivos";
import { cn } from "@/lib/utils";

type Props = {
  action: (prev: EstadoPonto, fd: FormData) => Promise<EstadoPonto>;
  employeeId: string;
  /** dia que veio do espelho (pode ser trocado) */
  data: string;
  /** último dia aceito no campo (hoje + 30) */
  max: string;
};

const CLASSE_TEXTAREA =
  "w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:border-destructive";

export function NovaJustificativaForm({ action, employeeId, data, max }: Props) {
  const [estado, formAction] = useActionState(action, {});
  // campos controlados: um erro do servidor não apaga o que a pessoa já escreveu
  const [inicio, setInicio] = useState(data);
  const [fim, setFim] = useState(data);
  const [motivoTipo, setMotivoTipo] = useState<MotivoJustificativa | "">("");
  const [motivo, setMotivo] = useState("");
  const erro = (c: string) => estado.erros?.[c];
  const pedeComprovante = motivoTipo !== "" && MOTIVOS_COM_COMPROVANTE.includes(motivoTipo);

  return (
    <Formulario estado={estado} action={formAction} noValidate className="space-y-4 border-t p-5">
      <input type="hidden" name="employee_id" value={employeeId} />
      <ErroFormulario mensagem={estado.erro} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Campo id="ju-inicio" label="Dia" obrigatorio erro={erro("inicio")}>
          <Input
            id="ju-inicio"
            name="inicio"
            type="date"
            max={max}
            value={inicio}
            onChange={(e) => {
              setInicio(e.target.value);
              if (!fim || fim < e.target.value) setFim(e.target.value);
            }}
            aria-invalid={!!erro("inicio")}
          />
        </Campo>
        <Campo id="ju-fim" label="Até (se for mais de um dia)" erro={erro("fim")} dica="Atestado de vários dias: informe o último dia.">
          <Input id="ju-fim" name="fim" type="date" min={inicio || undefined} max={max} value={fim} onChange={(e) => setFim(e.target.value)} aria-invalid={!!erro("fim")} />
        </Campo>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">
          Motivo <span className="text-destructive">*</span>
        </legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {MOTIVOS_JUSTIFICATIVA.map((m) => (
            <label key={m} className={cn("cursor-pointer rounded-lg border p-3 text-sm transition-colors", motivoTipo === m ? "border-fct-tinta bg-fct-tinta/5 font-medium" : "hover:bg-muted/50")}>
              <input type="radio" name="motivo_tipo" value={m} checked={motivoTipo === m} onChange={() => setMotivoTipo(m)} className="sr-only" />
              {MOTIVO_JUSTIFICATIVA_LABEL[m]}
            </label>
          ))}
        </div>
        {erro("motivo_tipo") && <p className="mt-1 text-xs text-destructive">{erro("motivo_tipo")}</p>}
      </fieldset>

      <Campo id="ju-motivo" label="Explique o que aconteceu" obrigatorio erro={erro("motivo")} dica="O gestor lê isto para decidir. Fica no histórico.">
        <textarea
          id="ju-motivo"
          name="motivo"
          rows={3}
          maxLength={500}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder="Ex.: fui ao médico de manhã e cheguei às 10:30; segue a declaração"
          className={CLASSE_TEXTAREA}
          aria-invalid={!!erro("motivo")}
        />
      </Campo>

      <Campo
        id="ju-anexo"
        label={pedeComprovante ? "Comprovante (atestado / declaração)" : "Comprovante (opcional)"}
        erro={erro("anexo")}
        dica={pedeComprovante ? "Tire uma foto legível ou envie o PDF. Sem o comprovante, o gestor pode recusar." : "Foto ou PDF, até 20 MB."}
      >
        <Input id="ju-anexo" name="anexo" type="file" accept={ACCEPT_ARQUIVO} className="max-w-sm" aria-invalid={!!erro("anexo")} />
      </Campo>

      <BotaoSalvar rotuloPendente="Enviando…">Enviar justificativa</BotaoSalvar>
    </Formulario>
  );
}
