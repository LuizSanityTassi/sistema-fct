"use client";

import { TelaErro } from "@/components/layout/tela-erro";

/** Erro numa tela do portal: o menu continua no lugar e só o conteúdo mostra o aviso. */
export default function ErroDaTela({ error, retry }: { error: unknown; retry: () => void }) {
  return <TelaErro erro={error} tentarDeNovo={retry} />;
}
