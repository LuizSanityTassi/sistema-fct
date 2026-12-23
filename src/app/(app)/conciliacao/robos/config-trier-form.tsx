"use client";

import { useActionState } from "react";
import { AvisoSucesso, ErroFormulario } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ConfigTrier } from "@/lib/conciliacao/trier-robo";
import type { EstadoConfigTrier } from "./actions";

/** Período padrão da busca no Trier (só administrador). */
export function ConfigTrierForm({ action, config }: { action: (prev: EstadoConfigTrier, fd: FormData) => Promise<EstadoConfigTrier>; config: ConfigTrier }) {
  const [estado, salvar, salvando] = useActionState(action, {});
  return (
    <Formulario estado={estado} action={salvar} className="mt-4 flex flex-wrap items-end gap-3 border-t pt-4">
      <p className="w-full sobrescrito">Período padrão da busca (administrador)</p>
      <label className="text-sm">
        Dias para trás
        <Input key={`antes-${config.diasAntes}`} name="diasAntes" type="number" min={0} max={90} required defaultValue={config.diasAntes} className="mt-1 w-28" />
      </label>
      <label className="text-sm">
        Dias para a frente
        <Input key={`depois-${config.diasDepois}`} name="diasDepois" type="number" min={1} max={180} required defaultValue={config.diasDepois} className="mt-1 w-28" />
      </label>
      <Button type="submit" variant="outline" size="sm" disabled={salvando}>
        {salvando ? "Salvando…" : "Salvar padrão"}
      </Button>
      {(estado.erro || estado.ok) && <div className="w-full">{estado.erro ? <ErroFormulario mensagem={estado.erro} /> : <AvisoSucesso mensagem={estado.ok!} />}</div>}
    </Formulario>
  );
}
