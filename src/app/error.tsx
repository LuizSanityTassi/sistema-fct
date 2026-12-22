"use client";

import { TelaErro } from "@/components/layout/tela-erro";

/** Erro fora do menu (telas sem login, impressão) ou antes dele, quando o perfil da pessoa não pôde ser lido. */
export default function ErroGeral({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main id="conteudo" className="flex min-h-screen items-center justify-center bg-background px-4">
      <TelaErro erro={error} tentarDeNovo={retry} titulo="Não consegui abrir o portal" />
    </main>
  );
}
