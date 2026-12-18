"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Popover } from "@base-ui/react/popover";
import { ArrowRight, Bell, CircleCheckBig, Volume2, VolumeX } from "lucide-react";
import { Dica } from "@/components/ui/tooltip";
import { COR_SEVERIDADE, EVENTO_SINO, ROTULO_SEVERIDADE } from "@/lib/pendencias-visual";
import type { Severidade } from "@/lib/data/pendencias";
import { cn } from "@/lib/utils";

type Aviso = { id: string; severidade: Severidade; titulo: string; detalhe: string | null; href: string | null; created_at: string };
type Resumo = { total: number; criticas: number; itens: { id: string; severidade: Severidade; area: string; titulo: string; href: string }[]; avisos: Aviso[] };

const INTERVALO = 5 * 60_000;
const MINIMO = 60_000;
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

async function buscarResumo(): Promise<Resumo | null> {
  try {
    const r = await fetch("/api/pendencias", { cache: "no-store" });
    if (!r.headers.get("content-type")?.includes("application/json")) return null;
    const corpo = (await r.json()) as Resumo & { erro?: boolean };
    // pendências deram erro: os avisos ainda valem, e o resto mantém o último número
    return r.ok ? corpo : corpo.avisos?.length ? corpo : null;
  } catch {
    return null; // sem rede: mantém o último número
  }
}

// ---------- som de aviso novo ----------

const CHAVE_SOM = "sino-som";
const INTERVALO_AVISOS = 30_000;

let contexto: AudioContext | null = null;
/** O navegador só libera o áudio depois de um clique ou tecla da pessoa: cria/retoma o contexto nesse momento. */
function destravarAudio() {
  try {
    contexto ??= new AudioContext();
    if (contexto.state === "suspended") void contexto.resume();
  } catch {
    // sem áudio neste navegador: segue sem som
  }
}

/** Dois toques curtos ("ding-dong"), gerados no navegador: não depende de arquivo de som. */
function tocarSom() {
  try {
    const ctx = contexto;
    if (!ctx || ctx.state !== "running") return; // ainda travado pelo navegador: sem som, sem erro
    const agora = ctx.currentTime;
    [880, 1175].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const ganho = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const inicio = agora + i * 0.18;
      ganho.gain.setValueAtTime(0.0001, inicio);
      ganho.gain.exponentialRampToValueAtTime(0.25, inicio + 0.02);
      ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.35);
      osc.connect(ganho).connect(ctx.destination);
      osc.start(inicio);
      osc.stop(inicio + 0.4);
    });
  } catch {
    // sem som, sem problema
  }
}

async function buscarAvisos(): Promise<Aviso[] | null> {
  try {
    const r = await fetch("/api/avisos", { cache: "no-store" });
    if (!r.ok || !r.headers.get("content-type")?.includes("application/json")) return null;
    return ((await r.json()) as { avisos: Aviso[] }).avisos;
  } catch {
    return null;
  }
}

/** Sino do cabeçalho: contagem de pendências (buscada no navegador, sem atrasar a página) e as mais graves. */
export function SinoPendencias() {
  const pathname = usePathname();
  const [resumo, setResumo] = React.useState<Resumo | null>(null);
  const [aberto, setAberto] = React.useState(false);
  const ultima = React.useRef(0);
  // avisos que a tela já conhecia: só o que chega depois do primeiro carregamento toca o som
  const conhecidos = React.useRef<Set<string> | null>(null);
  // preferência guardada no navegador; só aparece dentro do painel (fechado no servidor), então não há descompasso na hidratação
  const [somLigado, setSomLigado] = React.useState(() => typeof window === "undefined" || window.localStorage.getItem(CHAVE_SOM) !== "0");
  const somRef = React.useRef(somLigado);

  React.useEffect(() => {
    // destrava o áudio no primeiro clique/tecla (regra dos navegadores)
    const destravar = () => destravarAudio();
    window.addEventListener("pointerdown", destravar, { once: true });
    window.addEventListener("keydown", destravar, { once: true });
    return () => {
      window.removeEventListener("pointerdown", destravar);
      window.removeEventListener("keydown", destravar);
    };
  }, []);

  const alternarSom = () => {
    const novo = !somRef.current;
    somRef.current = novo;
    setSomLigado(novo);
    window.localStorage.setItem(CHAVE_SOM, novo ? "1" : "0");
    if (novo) {
      destravarAudio();
      tocarSom(); // prévia do som ao ligar
    }
  };

  /** Toca o som se apareceu algum aviso que a tela ainda não conhecia (nunca no primeiro carregamento). */
  const conferirNovos = React.useCallback((lista: Aviso[]) => {
    const ids = new Set(lista.map((a) => a.id));
    const antes = conhecidos.current;
    conhecidos.current = ids;
    if (antes && somRef.current && lista.some((a) => !antes.has(a.id))) tocarSom();
  }, []);

  // ao trocar de página (depois de justificar, resolver…), a cada 5 min e quando a aba volta a ficar visível;
  // no máximo uma consulta por minuto. Os avisos têm consulta própria, leve, a cada 30 s com a aba visível.
  React.useEffect(() => {
    let vivo = true;
    const puxar = (forcar = false) => {
      if (!forcar && Date.now() - ultima.current < MINIMO) return;
      ultima.current = Date.now();
      void buscarResumo().then((r) => {
        if (!vivo || !r) return;
        conferirNovos(r.avisos);
        setResumo(r);
      });
    };
    const puxarAvisos = () => {
      if (document.visibilityState !== "visible") return;
      void buscarAvisos().then((lista) => {
        if (!vivo || !lista) return;
        conferirNovos(lista);
        setResumo((r) => (r ? { ...r, avisos: lista } : r));
      });
    };
    puxar();
    const ta = window.setInterval(puxarAvisos, INTERVALO_AVISOS);
    const t = window.setInterval(() => puxar(true), INTERVALO);
    const voltar = () => {
      if (document.visibilityState === "visible") puxar();
    };
    // uma tela acabou de gerar um aviso (fim do envio ao Omie): aparece na hora
    const atualizar = () => puxar(true);
    document.addEventListener("visibilitychange", voltar);
    window.addEventListener(EVENTO_SINO, atualizar);
    return () => {
      vivo = false;
      window.clearInterval(t);
      window.clearInterval(ta);
      document.removeEventListener("visibilitychange", voltar);
      window.removeEventListener(EVENTO_SINO, atualizar);
    };
  }, [pathname, conferirNovos]);

  /** `ids` marca esses avisos; sem `ids`, marca todos os não lidos da pessoa (inclusive os que a lista não mostra). */
  const marcarLidos = (ids?: string[]) => {
    setResumo((r) => (r ? { ...r, avisos: ids ? r.avisos.filter((a) => !ids.includes(a.id)) : [] } : r));
    if (!ids) conhecidos.current = new Set();
    void fetch("/api/avisos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ids ? { ids } : { todos: true }) })
      .then(async (r) => {
        if (r.ok) return;
        const atual = await buscarResumo(); // não marcou: o aviso volta a aparecer
        if (atual) setResumo(atual);
      })
      .catch(() => undefined);
  };

  const avisos = resumo?.avisos ?? [];
  const pendencias = resumo?.total ?? 0;
  const total = pendencias + avisos.length;
  const urgente = !!resumo?.criticas || avisos.some((a) => a.severidade === "critico" || a.severidade === "alto");
  const partes = [avisos.length ? `${avisos.length} ${avisos.length === 1 ? "aviso" : "avisos"}` : "", pendencias ? `${pendencias} ${pendencias === 1 ? "pendência" : "pendências"}` : ""].filter(Boolean);
  const rotulo = resumo ? partes.join(" e ") || "Nenhuma pendência" : "Pendências";

  return (
    <Popover.Root open={aberto} onOpenChange={setAberto}>
      <Dica texto={rotulo} lado="bottom" desligada={aberto}>
        <Popover.Trigger
          aria-label={rotulo}
          className="relative flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-muted data-[popup-open]:text-foreground"
        >
          <Bell className="size-[18px]" aria-hidden />
          {total > 0 && (
            <span
              aria-hidden
              className={cn(
                "absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold text-white ring-2 ring-background",
                urgente ? "bg-fct-red" : "bg-foreground/80 dark:text-background",
              )}
            >
              {total > 99 ? "99+" : total}
            </span>
          )}
        </Popover.Trigger>
      </Dica>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={8} className="z-50">
          <Popover.Popup className="w-[min(22rem,calc(100vw-2rem))] origin-(--transform-origin) rounded-xl border bg-popover text-popover-foreground shadow-lg transition-[opacity,transform] duration-150 outline-none data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
            {avisos.length > 0 && (
              <div className="border-b">
                <div className="flex items-center justify-between px-4 pt-3 pb-1">
                  <span className="text-sm font-semibold">Avisos</span>
                  <button type="button" onClick={() => marcarLidos()} className="text-xs text-fct-tinta underline">
                    marcar todos como lidos
                  </button>
                </div>
                <ul className="max-h-72 overflow-y-auto pb-1">
                  {avisos.map((a) => (
                    <li key={a.id} className="flex items-start gap-3 px-4 py-2.5">
                      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", COR_SEVERIDADE[a.severidade].ponto)} aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm leading-snug">{a.titulo}</p>
                        {a.detalhe && <p className="mt-1 text-xs break-words whitespace-pre-line text-muted-foreground">{a.detalhe}</p>}
                        <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                          <span className="tabular-nums">{quando(a.created_at)}</span>
                          {a.href && (
                            <Link href={a.href} onClick={() => setAberto(false)} className="text-fct-tinta underline">
                              abrir
                            </Link>
                          )}
                          <button type="button" onClick={() => marcarLidos([a.id])} className="text-fct-tinta underline">
                            marcar como lido
                          </button>
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex items-center justify-between border-b px-4 py-3">
              <Popover.Title className="text-sm font-semibold">Precisa da sua atenção</Popover.Title>
              <div className="flex items-center gap-2">
                {pendencias > 0 && <span className="text-xs text-muted-foreground tabular-nums">{pendencias}</span>}
                <button
                  type="button"
                  onClick={alternarSom}
                  aria-pressed={somLigado}
                  aria-label={somLigado ? "Desligar o som dos avisos" : "Ligar o som dos avisos"}
                  title={somLigado ? "Som dos avisos ligado" : "Som dos avisos desligado"}
                  className="flex size-6 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {somLigado ? <Volume2 className="size-4" aria-hidden /> : <VolumeX className="size-4" aria-hidden />}
                </button>
              </div>
            </div>
            {!resumo ? (
              <div className="space-y-2 p-4">
                <div className="esqueleto h-4 w-3/4" />
                <div className="esqueleto h-4 w-2/3" />
                <div className="esqueleto h-4 w-1/2" />
              </div>
            ) : resumo.itens.length === 0 ? (
              <p className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
                <CircleCheckBig className="size-4 text-emerald-600" aria-hidden />
                Nenhuma pendência nos módulos que você usa.
              </p>
            ) : (
              <ul className="max-h-80 overflow-y-auto py-1">
                {resumo.itens.map((p) => (
                  <li key={p.id}>
                    <Link href={p.href} onClick={() => setAberto(false)} className="flex items-start gap-3 px-4 py-2.5 transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted/60">
                      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", COR_SEVERIDADE[p.severidade].ponto)} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="sr-only">{ROTULO_SEVERIDADE[p.severidade]}: </span>
                        <span className="block text-sm leading-snug">{p.titulo}</span>
                        <span className="text-xs text-muted-foreground">{p.area}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link
              href="/pendencias"
              onClick={() => setAberto(false)}
              className="flex items-center justify-center gap-1 rounded-b-xl border-t px-4 py-2.5 text-sm font-medium transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted/60"
            >
              Abrir a central de pendências
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
