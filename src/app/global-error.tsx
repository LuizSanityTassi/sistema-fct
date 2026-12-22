"use client";

import { TelaErro } from "@/components/layout/tela-erro";
import { SCRIPT_TEMA } from "@/lib/tema";
import "./globals.css";

/** Último recurso: o próprio layout raiz falhou. Por isso traz o <html> e o estilo dele. */
export default function ErroDoPortal({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className="h-full antialiased">
      <head>
        <title>Portal de Gestão FCT</title>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
      </head>
      <body className="flex min-h-full items-center justify-center bg-background px-4 text-foreground">
        <TelaErro erro={error} tentarDeNovo={retry} titulo="Não consegui abrir o portal" />
      </body>
    </html>
  );
}
