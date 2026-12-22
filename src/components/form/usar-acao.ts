"use client";

import * as React from "react";
import { unstable_rethrow } from "next/navigation";
import { avisar } from "@/lib/avisar";

/** O que a Server Action de um botão devolve: `erro` = não deu certo (e por quê); `ok` = frase para mostrar quando deu. */
export type ResultadoAcao = { erro?: string | null; ok?: string | null } | void;
export type AcaoDeBotao = (formData: FormData) => Promise<ResultadoAcao>;

const SEM_RESPOSTA = "Não deu para confirmar se terminou. Atualize a página e confira antes de tentar de novo.";

/** Roda uma Server Action fora de um <form>: um clique por vez, erro sempre visível e aviso rápido quando dá certo. */
export function useAcao(action: AcaoDeBotao, { sucesso, aoTerminar }: { sucesso?: string; aoTerminar?: () => void } = {}) {
  const [erro, setErro] = React.useState<string | null>(null);
  const [pendente, iniciar] = React.useTransition();
  const rodar = (fd: FormData) => {
    if (pendente) return;
    iniciar(async () => {
      setErro(null);
      try {
        const r = await action(fd);
        if (r?.erro) return setErro(r.erro);
        const frase = r?.ok ?? sucesso;
        if (frase) avisar(frase);
        aoTerminar?.();
      } catch (e) {
        unstable_rethrow(e); // redirect() e notFound() seguem o caminho do Next
        setErro(SEM_RESPOSTA);
      }
    });
  };
  return { rodar, pendente, erro, limparErro: () => setErro(null) };
}
