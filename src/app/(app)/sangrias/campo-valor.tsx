"use client";

import * as React from "react";
import { Campo } from "@/components/form/campo";
import { Input } from "@/components/ui/input";
import { formatarMoeda } from "@/lib/formatos";
import { cn } from "@/lib/utils";
import { lerNumero } from "@/lib/validacao/numeros";

/** Valor em reais que mostra, enquanto a pessoa digita, quanto vai ser gravado: um zero a mais aparece antes de salvar. */
export function CampoValor({ label, erro }: { label: string; erro?: string }) {
  const [digitado, setDigitado] = React.useState("");
  const valor = lerNumero(digitado);
  // zero ainda é valor pela metade ("0,50")
  const mostrar = !!digitado.trim() && valor !== 0;
  const valido = valor !== null && valor > 0;
  return (
    <div className="grid content-start gap-1.5">
      <Campo id="valor" label={label} obrigatorio erro={erro}>
        <div className="relative">
          <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">R$</span>
          <Input
            id="valor"
            name="valor"
            inputMode="decimal"
            placeholder="0,00"
            autoComplete="off"
            className="pl-9 tabular-nums"
            onChange={(e) => setDigitado(e.target.value)}
            aria-required
            aria-invalid={!!erro}
            aria-describedby={[erro && "valor-erro", mostrar && "valor-entendido"].filter(Boolean).join(" ") || undefined}
          />
        </div>
      </Campo>
      {mostrar && (
        <p id="valor-entendido" aria-live="polite" className={cn("text-xs", valido ? "text-muted-foreground tabular-nums" : "font-medium text-destructive")}>
          {valido ? `Vai ser gravado: ${formatarMoeda(valor)}` : "Confira o valor: os centavos vão depois da vírgula, como em 48,21 ou 1.250,00."}
        </p>
      )}
    </div>
  );
}
