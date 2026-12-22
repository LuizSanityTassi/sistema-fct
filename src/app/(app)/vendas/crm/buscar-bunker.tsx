"use client";

import { useActionState } from "react";
import { CloudDownload } from "lucide-react";
import { AvisoAtencao, AvisoSucesso, ErroFormulario } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { buscarCrmBunker } from "./actions";

/** Busca o CRM direto na API do Bunker (sem exportar arquivo): de um dia a outro, até 3 por vez. */
export function BuscarBunker({ inicio, ontem }: { inicio: string; ontem: string }) {
  const [estado, enviar, pendente] = useActionState(buscarCrmBunker, {});
  return (
    <Formulario estado={estado} aoSalvar="manter" action={enviar} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">De</span>
          <Input type="date" name="de" defaultValue={inicio} max={ontem} required disabled={pendente} className="w-44" />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Até</span>
          <Input type="date" name="ate" defaultValue={ontem} max={ontem} required disabled={pendente} className="w-44" />
        </label>
        <Button type="submit" disabled={pendente}>
          <CloudDownload data-icon="inline-start" />
          {pendente ? "Buscando no Bunker… (perto de 2 min por dia)" : "Buscar do Bunker"}
        </Button>
      </div>
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      {estado.avisos?.map((a, i) => (
        <AvisoAtencao key={i} mensagem={a} />
      ))}
    </Formulario>
  );
}
