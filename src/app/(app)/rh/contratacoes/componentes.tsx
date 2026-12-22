"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Formulario } from "@/components/form/formulario";
import type { EstadoContratacao } from "./actions";

function Gerar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="rounded-md bg-[#ffd100] px-4 py-2 text-sm font-semibold text-black disabled:opacity-60">
      {pending ? "Criando…" : "Criar link"}
    </button>
  );
}

export function FormularioNovoLink({ action }: { action: (estado: EstadoContratacao, fd: FormData) => Promise<EstadoContratacao> }) {
  const [estado, formAction] = useActionState(action, {});
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="rounded-lg border bg-white p-4">
      <Formulario estado={estado} action={formAction} className="flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-60 text-sm">
          <span className="font-medium">Nome da pessoa (opcional)</span>
          <input name="nome_previsto" maxLength={120} className="mt-1 w-full rounded-md border px-3 py-2" placeholder="Ex.: Alessandra" />
        </label>
        <Gerar />
      </Formulario>
      {estado.erro && <p className="mt-3 text-sm text-red-700">{estado.erro}</p>}
      {estado.link && (
        <div className="mt-3 rounded-md bg-emerald-50 p-3 text-sm">
          <p className="font-medium">Link criado (válido por 72 horas):</p>
          <p className="mt-1 break-all font-mono text-xs">{estado.link}</p>
          <button
            type="button"
            className="mt-2 rounded border px-3 py-1 text-xs"
            onClick={() => {
              navigator.clipboard.writeText(estado.link ?? "");
              setCopiado(true);
            }}
          >
            {copiado ? "Copiado" : "Copiar link"}
          </button>
        </div>
      )}
    </div>
  );
}

export function CopiarLink({ token }: { token: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <button
      type="button"
      className="rounded border px-3 py-1 text-xs"
      onClick={() => {
        navigator.clipboard.writeText(`${window.location.origin}/contratar/${token}`);
        setCopiado(true);
      }}
    >
      {copiado ? "Link copiado" : "Copiar link"}
    </button>
  );
}
