"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Formulario } from "@/components/form/formulario";
import { CAMPOS_CONTRATACAO, DOCUMENTOS_CONTRATACAO } from "@/lib/rh/contratacao";
import type { EstadoEnvio } from "./actions";

type Props = {
  action: (estado: EstadoEnvio, fd: FormData) => Promise<EstadoEnvio>;
  nomePrevisto: string | null;
};

function Enviar() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-md bg-[#ffd100] px-4 py-3 text-base font-semibold text-black disabled:opacity-60"
    >
      {pending ? "Enviando…" : "Enviar"}
    </button>
  );
}

export function FormularioContratacao({ action, nomePrevisto }: Props) {
  const [estado, formAction] = useActionState(action, {});

  if (estado.enviado) {
    return (
      <div className="rounded-lg border bg-white p-6 text-center">
        <h1 className="text-xl font-semibold">Recebemos seus dados</h1>
        <p className="mt-2 text-sm text-neutral-600">
          Obrigado. O Departamento Pessoal vai conferir as informações e falar com você pelo WhatsApp.
        </p>
      </div>
    );
  }

  return (
    <Formulario estado={estado} action={formAction} className="space-y-6 rounded-lg border bg-white p-5" noValidate>
      <div>
        <h1 className="text-xl font-semibold">Formulário de admissão</h1>
        <p className="mt-1 text-sm text-neutral-600">
          {nomePrevisto ? `Olá, ${nomePrevisto}. ` : ""}Preencha seus dados e envie os documentos. Este link vale por 72 horas.
        </p>
      </div>

      {estado.erro && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">{estado.erro}</p>}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Seus dados</h2>
        {CAMPOS_CONTRATACAO.map((c) => (
          <label key={c.nome} className="block text-sm">
            <span className="font-medium">
              {c.rotulo}
              {c.obrigatorio ? " *" : ""}
            </span>
            {c.tipo === "select" ? (
              <select name={c.nome} autoComplete="off" className="mt-1 w-full rounded-md border bg-white px-3 py-2 text-base" defaultValue="">
                <option value="">Escolha…</option>
                {c.opcoes?.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : (
              <input
                name={c.nome}
                autoComplete="off"
                type={c.tipo ?? "text"}
                maxLength={c.tipo === "date" ? undefined : c.max}
                inputMode={c.nome === "cpf" || c.nome === "cep" || c.nome === "telefone" ? "numeric" : undefined}
                className={`mt-1 w-full rounded-md border px-3 py-2 text-base ${c.tipo === "date" ? "" : "uppercase"}`}
              />
            )}
            {estado.erros?.[c.nome] && <span className="text-xs text-red-700">{estado.erros[c.nome]}</span>}
          </label>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Documentos (foto ou PDF)</h2>
        {DOCUMENTOS_CONTRATACAO.map((d) => (
          <label key={d.tipo} className="block text-sm">
            <span className="font-medium">
              {d.rotulo}
              {d.obrigatorio ? " *" : ""}
            </span>
            <input
              name={`doc_${d.tipo}`}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              capture={d.tipo === "foto" ? "user" : "environment"}
              className="mt-1 block w-full text-sm"
            />
            {estado.erros?.[`doc_${d.tipo}`] && <span className="text-xs text-red-700">{estado.erros[`doc_${d.tipo}`]}</span>}
          </label>
        ))}
      </section>

      <p className="text-xs text-neutral-500">
        Seus dados e documentos são usados só para a admissão na Farmácia do Trabalhador e ficam guardados com acesso restrito ao RH.
      </p>

      <Enviar />
    </Formulario>
  );
}
