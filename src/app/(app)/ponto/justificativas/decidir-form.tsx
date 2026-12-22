"use client";

import { useActionState, useState } from "react";
import { Check, CheckCheck, X } from "lucide-react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { AvisoSucesso, Campo, ErroFormulario } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { EstadoPonto } from "@/lib/ponto/form";

type Decisao = "abonar" | "registrar" | "recusar";

type Props = {
  action: (prev: EstadoPonto, fd: FormData) => Promise<EstadoPonto>;
  id: string;
  resumo: string;
  /** mês fechado: só o administrador decide, com o motivo da exceção */
  mesFechado: boolean;
};

const TEXTO: Record<Decisao, { titulo: string; explica: string; botao: string }> = {
  abonar: {
    titulo: "Abonar",
    explica: "O período vira ausência abonada (atestado, licença ou abono): o dia não conta falta nem débito no banco de horas.",
    botao: "Abonar",
  },
  registrar: {
    titulo: "Aceitar sem abonar",
    explica: "A justificativa fica registrada no ponto, mas o débito (atraso, falta, saída antes) continua contando.",
    botao: "Aceitar sem abonar",
  },
  recusar: {
    titulo: "Recusar",
    explica: "A justificativa não é aceita. O colaborador vê o seu motivo e pode mandar de novo com o comprovante.",
    botao: "Recusar",
  },
};

/** Botões de decisão de uma justificativa (abre o diálogo para a resposta). */
export function DecidirJustificativa({ action, id, resumo, mesFechado }: Props) {
  const [decisao, setDecisao] = useState<Decisao | null>(null);
  const [estado, formAction] = useActionState(action, {});
  return (
    <>
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button type="button" size="sm" onClick={() => setDecisao("abonar")}>
          <CheckCheck aria-hidden /> Abonar
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setDecisao("registrar")}>
          <Check aria-hidden /> Aceitar sem abonar
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setDecisao("recusar")}>
          <X aria-hidden /> Recusar
        </Button>
      </div>
      <Dialog open={!!decisao} onOpenChange={(a) => !a && setDecisao(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{decisao ? `${TEXTO[decisao].titulo} justificativa` : ""}</DialogTitle>
            <DialogDescription>{resumo}</DialogDescription>
          </DialogHeader>
          {estado.ok ? (
            <AvisoSucesso mensagem={estado.ok} />
          ) : (
            <Formulario estado={estado} action={formAction} className="space-y-3">
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="decisao" value={decisao ?? ""} />
              {decisao && <p className="text-sm text-muted-foreground">{TEXTO[decisao].explica}</p>}
              <ErroFormulario mensagem={estado.erro} />
              <Campo id={`jresp-${id}`} label={decisao === "recusar" ? "Motivo da recusa" : "Observação (opcional)"} obrigatorio={decisao === "recusar"}>
                <Input id={`jresp-${id}`} name="resposta" maxLength={500} placeholder={decisao === "recusar" ? "O colaborador vai ler esta resposta" : ""} />
              </Campo>
              {mesFechado && (
                <Campo id={`jfech-${id}`} label="Motivo da exceção (mês fechado)" obrigatorio dica="Só o administrador altera um mês fechado; o motivo vai para a auditoria.">
                  <Input id={`jfech-${id}`} name="motivo_fechado" maxLength={300} />
                </Campo>
              )}
              <BotaoSalvar variant={decisao === "recusar" ? "destructive" : "default"} rotuloPendente="Salvando…">
                {decisao ? TEXTO[decisao].botao : ""}
              </BotaoSalvar>
            </Formulario>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
