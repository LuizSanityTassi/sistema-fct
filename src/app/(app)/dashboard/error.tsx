"use client";

import { TelaErro } from "@/components/layout/tela-erro";

export default function ErroPainel({ error, retry }: { error: unknown; retry: () => void }) {
  return <TelaErro erro={error} tentarDeNovo={retry} titulo="Não consegui carregar o painel" />;
}
