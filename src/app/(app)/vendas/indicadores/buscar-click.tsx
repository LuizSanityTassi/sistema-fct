"use client";

import { useActionState } from "react";
import { CloudDownload } from "lucide-react";
import { AvisoAtencao, AvisoSucesso, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Button } from "@/components/ui/button";
import { buscarClickAgora, buscarProdutosClickAgora } from "./actions";

/** Busca no Click agora (o robô faz sozinho todo dia de manhã). */
export function BuscarClick() {
  const [estado, enviar, pendente] = useActionState(buscarClickAgora, {});
  return (
    <Formulario estado={estado} aoSalvar="manter" action={enviar} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">O que buscar</span>
          <SelectNativo name="refazer" defaultValue="0" disabled={pendente} className="w-72">
            <option value="0">Mês atual, anterior e o que faltar</option>
            <option value="3">Os 3 últimos meses de novo</option>
            <option value="13">Os 13 últimos meses de novo</option>
            <option value="25">Os 25 meses de novo</option>
          </SelectNativo>
        </label>
        <Button type="submit" disabled={pendente}>
          <CloudDownload data-icon="inline-start" />
          {pendente ? "Buscando no Click… (até 4 min)" : "Buscar do Click agora"}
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

/** Busca os produtos no Click agora (o robô faz sozinho todo dia de manhã, em 3 rodadas). */
export function BuscarProdutosClick() {
  const [estado, enviar, pendente] = useActionState(buscarProdutosClickAgora, {});
  return (
    <Formulario estado={estado} aoSalvar="manter" action={enviar} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Lojas</span>
          <SelectNativo name="forcar" defaultValue="0" disabled={pendente} className="w-72">
            <option value="0">Só as que ainda não têm a foto de hoje</option>
            <option value="1">Todas de novo</option>
          </SelectNativo>
        </label>
        <Button type="submit" variant="outline" disabled={pendente}>
          <CloudDownload data-icon="inline-start" />
          {pendente ? "Buscando produtos… (até 4 min)" : "Buscar produtos agora"}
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
