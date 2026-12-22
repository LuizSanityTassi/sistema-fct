"use client";

import * as React from "react";
import { useActionState } from "react";
import { Send } from "lucide-react";
import { AvisoSucesso, Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { Button } from "@/components/ui/button";
import { STATUS_DENUNCIA, type StatusDenuncia } from "@/lib/denuncias/rotulos";
import type { EstadoResposta } from "../../actions";

export function RespostaForm({ action, status }: { action: (prev: EstadoResposta, fd: FormData) => Promise<EstadoResposta>; status: StatusDenuncia }) {
  const [estado, enviar, pendente] = useActionState(action, {});
  const textoRef = React.useRef<HTMLTextAreaElement>(null);
  const [interna, setInterna] = React.useState(false);

  // salvou: limpa só o texto e deixa a marca de anotação interna como está. O reset() do formulário desmarcava a caixa
  // sem a tela saber: ela continuava dizendo "Só o comitê vê" e a anotação seguinte ia para quem denunciou.
  React.useEffect(() => {
    if (estado.ok && textoRef.current) textoRef.current.value = "";
  }, [estado]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        // a tela diz "Só o comitê vê": vai como interna, esteja a caixa como estiver
        if (interna) fd.set("interna", "on");
        React.startTransition(() => enviar(fd));
      }}
      className="space-y-4"
    >
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      <Campo id="status" label="Situação">
        <SelectNativo id="status" name="status" defaultValue={status} key={status}>
          {Object.entries(STATUS_DENUNCIA).map(([v, r]) => (
            <option key={v} value={v}>
              {r}
            </option>
          ))}
        </SelectNativo>
      </Campo>
      <Campo id="mensagem" label={interna ? "Anotação interna" : "Mensagem para quem denunciou"} dica={interna ? "Só o comitê vê." : "Quem denunciou vê ao consultar com o protocolo e a chave."}>
        <textarea
          ref={textoRef}
          id="mensagem"
          name="mensagem"
          rows={5}
          maxLength={5000}
          className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        />
      </Campo>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="interna" checked={interna} onChange={(e) => setInterna(e.target.checked)} className="size-4" />
        Anotação interna (quem denunciou não vê)
      </label>
      <Button type="submit" disabled={pendente}>
        <Send data-icon="inline-start" />
        {pendente ? "Salvando…" : "Salvar"}
      </Button>
    </form>
  );
}
