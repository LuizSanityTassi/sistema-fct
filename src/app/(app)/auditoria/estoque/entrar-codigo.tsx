"use client";

import { useActionState, useState } from "react";
import { ArrowRight } from "lucide-react";
import { ErroFormulario } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { entrarAuditoriaEstoque } from "./actions";

/** Entrar numa auditoria de estoque com o código de 6 letras que o auditor passou (ou que veio no link/QR Code). */
export function EntrarComCodigo({ codigoInicial = "" }: { codigoInicial?: string }) {
  const [estado, enviar, pendente] = useActionState(entrarAuditoriaEstoque, {});
  const [codigo, setCodigo] = useState(codigoInicial);
  return (
    <Formulario estado={estado} action={enviar} className="space-y-3 rounded-xl border bg-card p-5">
      <div>
        <h2 className="text-sm font-semibold">Entrar numa contagem</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">Para quem vai contar: digite o código que o auditor passou.</p>
      </div>
      <ErroFormulario mensagem={estado.erro} />
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Código da auditoria</span>
        <Input
          name="codigo"
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
          maxLength={6}
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="ABC234"
          className="h-12 text-center font-mono text-2xl tracking-[0.3em] uppercase"
        />
      </label>
      <Button type="submit" size="lg" className="w-full" disabled={pendente || codigo.length !== 6}>
        {pendente ? "Entrando…" : "Entrar e começar a contar"}
        <ArrowRight data-icon="inline-end" />
      </Button>
    </Formulario>
  );
}
