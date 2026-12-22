"use client";

import { Toast } from "@base-ui/react/toast";
import { CircleCheck, Info, OctagonAlert, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { filaDeAvisos, type TomAvisoRapido } from "@/lib/avisar";
import { TEXTO } from "@/lib/tons";
import { cn } from "@/lib/utils";

const ICONE: Record<TomAvisoRapido, LucideIcon> = { sucesso: CircleCheck, info: Info, atencao: TriangleAlert, perigo: OctagonAlert };
const ehTom = (v: string | undefined): v is TomAvisoRapido => !!v && Object.hasOwn(ICONE, v);

function Lista() {
  const { toasts } = Toast.useToastManager();
  return toasts.map((t) => {
    const tom = ehTom(t.type) ? t.type : "info";
    const Icone = ICONE[tom];
    return (
      <Toast.Root
        key={t.id}
        toast={t}
        className="flex items-start gap-3 rounded-xl border bg-popover p-3.5 text-sm text-popover-foreground shadow-lg transition-[opacity,transform] duration-200 data-ending-style:translate-y-2 data-ending-style:opacity-0 data-limited:hidden data-starting-style:translate-y-2 data-starting-style:opacity-0 motion-reduce:transition-none"
      >
        <Icone className={cn("mt-0.5 size-4 shrink-0", TEXTO[tom])} aria-hidden />
        <div className="min-w-0 flex-1">
          <Toast.Title className="font-medium break-words" />
          <Toast.Description className="mt-0.5 break-words text-muted-foreground" />
        </div>
        <Toast.Close aria-label="Fechar aviso" render={<Button variant="ghost" size="icon-xs" className="-mt-0.5 -mr-1 text-muted-foreground" />}>
          <X />
        </Toast.Close>
      </Toast.Root>
    );
  });
}

/** Onde os avisos de `avisar()` aparecem: canto de baixo, por cima da página, sem tapar os botões do celular. */
export function AvisosRapidos() {
  return (
    <Toast.Provider toastManager={filaDeAvisos} limit={3}>
      <Toast.Portal>
        <Toast.Viewport aria-label="Avisos" className="fixed right-4 bottom-4 z-60 flex w-[calc(100vw-2rem)] flex-col gap-2 outline-none sm:w-96 print:hidden">
          <Lista />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}
