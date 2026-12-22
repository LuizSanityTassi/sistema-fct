"use client";

import * as React from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { Input } from "@/components/ui/input";
import { reduzirFoto } from "@/lib/caixa/foto";
import { conferirAnexos } from "@/lib/chamados/anexos";
import { ACCEPT_ARQUIVO } from "@/lib/rh/arquivos";

type Props = Omit<React.ComponentProps<typeof Input>, "type" | "accept" | "multiple" | "onChange"> & {
  /** true enquanto as fotos são reduzidas: o formulário não pode ser enviado nesse meio-tempo */
  aoPreparar: (preparando: boolean) => void;
};

/**
 * Campo de arquivos do chamado. A redução das fotos acontece ao escolher (e não ao enviar): assim o botão de enviar
 * continua travando no primeiro clique e o chamado não sai duplicado.
 */
export function CampoAnexos({ aoPreparar, ...props }: Props) {
  const [erro, setErro] = React.useState<string>();
  const [preparando, setPreparando] = React.useState(false);

  async function escolher(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const escolhidos = [...(input.files ?? [])];
    setErro(undefined);
    if (escolhidos.length === 0) return;
    setPreparando(true);
    aoPreparar(true);
    try {
      const prontos = await Promise.all(escolhidos.map(reduzirFoto));
      const r = conferirAnexos(prontos);
      if (r.erro) {
        input.value = "";
        setErro(r.erro);
        return;
      }
      if (prontos.some((a, i) => a !== escolhidos[i])) {
        const dt = new DataTransfer();
        for (const a of prontos) dt.items.add(a);
        input.files = dt.files; // não dispara onChange de novo
      }
    } finally {
      setPreparando(false);
      aoPreparar(false);
    }
  }

  return (
    <div className="min-w-0">
      <Input {...props} type="file" accept={ACCEPT_ARQUIVO} multiple onChange={escolher} aria-invalid={props["aria-invalid"] || !!erro} />
      {preparando && (
        <p role="status" className="mt-1 text-xs text-muted-foreground">
          Preparando as fotos…
        </p>
      )}
      {erro && (
        <p role="alert" className="mt-1 text-xs font-medium text-destructive">
          {erro}
        </p>
      )}
    </div>
  );
}

/** Botão de envio que também espera as fotos ficarem prontas (sem perder a trava do "Enviando…"). */
export function BotaoEnviarComAnexos({ preparando, ...props }: React.ComponentProps<typeof BotaoSalvar> & { preparando: boolean }) {
  return <BotaoSalvar {...props} {...(preparando ? { disabled: true } : {})} />;
}
