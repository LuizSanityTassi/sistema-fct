"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useAcao } from "@/components/form/usar-acao";
import type { RespostaCelula } from "../caixa-contabil/actions";

type Props = { action: (fd: FormData) => Promise<RespostaCelula>; campos: Record<string, string>; valorAtual: string; rotulo: string; placeholder?: string; podeEditar: boolean };

/** Campo de texto que salva ao sair (ex.: motivo da diferença na conferência de caixa). */
export function CampoTexto({ action, campos, valorAtual, rotulo, placeholder, podeEditar }: Props) {
  const router = useRouter();
  const [texto, setTexto] = React.useState(valorAtual);
  const idErro = React.useId();
  const { rodar, erro } = useAcao(async (fd) => ({ erro: (await action(fd)).erro }), { aoTerminar: () => router.refresh() });
  const salvar = () => {
    if (texto.trim() === valorAtual.trim()) return;
    const fd = new FormData();
    for (const [k, v] of Object.entries(campos)) fd.set(k, v);
    fd.set("valor", texto);
    rodar(fd);
  };
  if (!podeEditar) return <p className="text-xs text-muted-foreground">{valorAtual || placeholder}</p>;
  return (
    <>
      <input
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={salvar}
        aria-label={rotulo}
        aria-invalid={!!erro || undefined}
        aria-describedby={erro ? idErro : undefined}
        placeholder={placeholder}
        maxLength={300}
        className={`w-full rounded border border-dashed border-input bg-transparent px-2 py-1 text-xs ${erro ? "border-red-400 text-red-700" : ""}`}
      />
      {erro && (
        <p id={idErro} role="alert" className="mt-1 text-xs text-red-700">
          {erro}
        </p>
      )}
    </>
  );
}
