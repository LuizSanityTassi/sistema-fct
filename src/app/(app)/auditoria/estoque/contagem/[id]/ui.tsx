"use client";

import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ROTULO_SITUACAO, type Situacao } from "@/lib/estoque/motor";
import type { Tom } from "@/lib/tons";
import { cn } from "@/lib/utils";

export const TOM_SITUACAO: Record<Situacao, Tom> = { ok: "sucesso", falta: "perigo", sobra: "atencao", nao: "neutro", contado: "info", naocad: "perigo" };

export function SeloSituacao({ st }: { st: Situacao }) {
  return <Status tom={TOM_SITUACAO[st]}>{ROTULO_SITUACAO[st]}</Status>;
}

export function Kpi({ valor, rotulo, tom }: { valor: string; rotulo: string; tom?: "info" | "perigo" }) {
  return (
    <div className={cn("rounded-lg border bg-card px-3 py-2", tom === "info" && "border-sky-200 bg-sky-50/60 dark:bg-sky-950/30", tom === "perigo" && "border-red-200 bg-red-50/60 dark:bg-red-950/30")}>
      <div className="text-xl font-semibold tabular-nums">{valor}</div>
      <div className="text-xs text-muted-foreground">{rotulo}</div>
    </div>
  );
}

export function Progresso({ pct }: { pct: number }) {
  return (
    <div className="flex items-center gap-3">
      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.min(100, pct).toFixed(1)}%` }} />
      </div>
      <b className="w-14 text-right text-sm tabular-nums">{pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</b>
    </div>
  );
}

/** Diálogo de confirmação simples. */
export function Confirmar({
  aberto,
  titulo,
  children,
  rotulo,
  perigo,
  desabilitado,
  aoConfirmar,
  aoFechar,
}: {
  aberto: boolean;
  titulo: string;
  children?: React.ReactNode;
  rotulo: string;
  perigo?: boolean;
  desabilitado?: boolean;
  aoConfirmar: () => void;
  aoFechar: () => void;
}) {
  return (
    <Dialog open={aberto} onOpenChange={(a) => !a && aoFechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription render={<div />}>{children}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button type="button" variant={perigo ? "destructive" : "default"} disabled={desabilitado} onClick={aoConfirmar}>
            {rotulo}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// som e vibração da leitura
let actx: AudioContext | null = null;
export function bipe(ok: boolean, silencioso = false) {
  try {
    const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctx = W.AudioContext || W.webkitAudioContext;
    if (!Ctx) return;
    actx = actx || new Ctx();
    if (actx.state === "suspended") void actx.resume();
    if (silencioso) return;
    const tons: [number, number][] = ok ? [[1250, 0.12]] : [[330, 0.18], [220, 0.3]];
    let t = actx.currentTime;
    for (const [f, d] of tons) {
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.connect(g);
      g.connect(actx.destination);
      o.type = ok ? "sine" : "square";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.start(t);
      o.stop(t + d);
      t += d + 0.04;
    }
    const nav = navigator as Navigator & { userActivation?: { hasBeenActive: boolean } };
    if (nav.userActivation?.hasBeenActive && navigator.vibrate) navigator.vibrate(ok ? 60 : [150, 80, 150]);
  } catch {
    /* sem som */
  }
}
