"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Campo } from "@/components/form/campo";
import { CrachaBarras } from "@/components/rh/cracha-barras";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { codigoCrachaValido, novoCodigoCracha } from "@/lib/rh/cracha";

/** Código do crachá: gerado na hora ou digitado (o do crachá que a pessoa já usa). `salvo` = o que está no cadastro. */
export function CampoCracha({ inicial, salvo, erro }: { inicial: string; salvo: string | null; erro?: string }) {
  const [codigo, setCodigo] = useState(inicial);
  const invalido = codigo.length === 13 && !codigoCrachaValido(codigo);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid content-start gap-2">
        <Campo
          id="codigo_cracha"
          label="Código do crachá"
          erro={erro ?? (invalido ? "Esse número não é um código de barras válido. Confira os 13 números." : undefined)}
          dica="13 números, diferente para cada colaborador. Se a pessoa já tem crachá, digite o código dele."
        >
          <Input id="codigo_cracha" name="codigo_cracha" inputMode="numeric" autoComplete="off" className="font-mono" value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 13))} />
        </Campo>
        <Button type="button" size="sm" variant="outline" className="justify-self-start" onClick={() => setCodigo(novoCodigoCracha())}>
          <RefreshCw className="size-4" aria-hidden /> {codigo ? "Gerar outro" : "Gerar código"}
        </Button>
        {salvo && codigo !== salvo && <p className="text-xs text-amber-900">Ao salvar, o crachá com o código {salvo} deixa de valer no cadastro: será preciso imprimir outro.</p>}
      </div>
      <CrachaBarras codigo={codigo} />
    </div>
  );
}
