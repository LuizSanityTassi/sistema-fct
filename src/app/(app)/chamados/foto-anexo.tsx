"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Foto = { id: string; nome: string };

// O endereço gera um link de 60 s a cada pedido, então o otimizador de imagens do Next não serve aqui.
const endereco = (f: Foto) => `/api/arquivos/anexo/${f.id}`;

/** Imagem com aviso se não carregar (arquivo apagado ou internet caiu). */
function Imagem({ foto, alt, className, lazy = false }: { foto: Foto; alt: string; className: string; lazy?: boolean }) {
  const [falhou, setFalhou] = React.useState(false);
  if (falhou) return <span className="block rounded-lg border bg-muted px-3 py-6 text-center text-xs text-muted-foreground">Não foi possível carregar a imagem.</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={endereco(foto)} alt={alt} loading={lazy ? "lazy" : undefined} onError={() => setFalhou(true)} className={className} />;
}

/** Miniatura da foto do chamado. Ao tocar, abre grande aqui mesmo, com as outras fotos do chamado ao lado. */
export function FotoAnexo({ foto, fotos }: { foto: Foto; fotos: Foto[] }) {
  // null = fechado
  const [vendo, setVendo] = React.useState<number | null>(null);
  const atual = vendo === null ? null : fotos[vendo];
  const andar = (passo: number) => setVendo((i) => (i === null ? i : (i + passo + fotos.length) % fotos.length));

  return (
    <>
      <button
        type="button"
        onClick={() => setVendo(Math.max(0, fotos.findIndex((f) => f.id === foto.id)))}
        aria-label={`Ver a imagem ${foto.nome}`}
        className="mt-1 flex max-w-full cursor-zoom-in flex-col items-start gap-1 rounded-lg text-sm text-fct-tinta outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <Imagem foto={foto} alt="" lazy className="max-h-40 max-w-full rounded-lg border object-contain" />
        <span className="max-w-full truncate underline">{foto.nome}</span>
      </button>
      <Dialog open={atual !== null} onOpenChange={(aberto) => !aberto && setVendo(null)}>
        <DialogContent
          className="max-h-dvh grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-[min(56rem,calc(100%-2rem))]"
          onKeyDown={(e) => {
            if (fotos.length < 2) return;
            if (e.key === "ArrowLeft") andar(-1);
            if (e.key === "ArrowRight") andar(1);
          }}
        >
          {atual && vendo !== null && (
            <>
              <DialogHeader>
                <DialogTitle className="truncate pr-8">{atual.nome}</DialogTitle>
                <DialogDescription>{fotos.length > 1 ? `Imagem ${vendo + 1} de ${fotos.length}` : "Imagem do chamado"}</DialogDescription>
              </DialogHeader>
              <Imagem key={atual.id} foto={atual} alt={`Imagem anexada: ${atual.nome}`} className="mx-auto max-h-[calc(100dvh-12rem)] max-w-full rounded-lg object-contain" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2">
                  {fotos.length > 1 && (
                    <>
                      <Button type="button" variant="outline" onClick={() => andar(-1)}>
                        <ChevronLeft data-icon="inline-start" />
                        Anterior
                      </Button>
                      <Button type="button" variant="outline" onClick={() => andar(1)}>
                        Próxima
                        <ChevronRight data-icon="inline-end" />
                      </Button>
                    </>
                  )}
                </div>
                <Button variant="outline" nativeButton={false} render={<a href={endereco(atual)} />}>
                  <Download data-icon="inline-start" />
                  Baixar
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
