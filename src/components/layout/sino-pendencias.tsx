"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Popover } from "@base-ui/react/popover";
import { ArrowRight, Bell, CircleCheckBig, CloudOff, TriangleAlert, Volume2, VolumeX } from "lucide-react";
import { EntrarDeNovo } from "@/components/layout/entrar-de-novo";
import { Dica } from "@/components/ui/tooltip";
import { COR_SEVERIDADE, EVENTO_SINO, ROTULO_SEVERIDADE } from "@/lib/pendencias-visual";
import { textoAreasComFalha, type EstadoCentral, type Falha, type Severidade } from "@/lib/pendencias/central";
import { avisar } from "@/lib/avisar";
import { cn } from "@/lib/utils";

type Aviso = { id: string; severidade: Severidade; titulo: string; detalhe: string | null; href: string | null; created_at: string };
/** `estado` "erro": as pendências não foram consultadas (os avisos podem ter vindo). */
type Resumo = { estado: EstadoCentral; falhas: Falha[]; total: number; criticas: number; itens: { id: string; severidade: Severidade; area: string; titulo: string; href: string }[] };
/** Avisos e pendências são lidos à parte: um pode falhar sem o outro. `avisos` null = não deu para ler os avisos. */
type Resposta = Resumo & { avisos: Aviso[] | null };
/** O servidor respondeu que o login venceu: tentar de novo não resolve, a pessoa precisa entrar. */
const SEM_LOGIN = "sem_login";

const INTERVALO = 5 * 60_000;
const MINIMO = 60_000;
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

/** null = não chegou resposta que preste (sem rede, erro do servidor). */
async function buscar<T>(rota: string, serve: (corpo: Partial<T>) => boolean): Promise<T | typeof SEM_LOGIN | null> {
  try {
    const r = await fetch(rota, { cache: "no-store" });
    if (r.status === 401 || (r.redirected && new URL(r.url).pathname === "/login")) return SEM_LOGIN;
    if (!r.headers.get("content-type")?.includes("application/json")) return null;
    const corpo = (await r.json()) as Partial<T>;
    return serve(corpo) ? (corpo as T) : null;
  } catch {
    return null;
  }
}
const buscarResumo = () => buscar<Resposta>("/api/pendencias", (c) => !!c.estado && !!c.itens);
const buscarAvisos = () => buscar<{ avisos: Aviso[] }>("/api/avisos", (c) => !!c.avisos);

/** Consulta que falhou não apaga o que já se sabia: ficam os últimos números, marcados como desatualizados. */
function juntar(antes: Resumo | null, chegou: Resumo): { resumo: Resumo; desatualizado: boolean } {
  if (chegou.estado !== "erro" || !antes || antes.estado === "erro") return { resumo: chegou, desatualizado: false };
  return { resumo: antes, desatualizado: true };
}

// ---------- som de aviso novo ----------

const CHAVE_SOM = "sino-som";
const INTERVALO_AVISOS = 30_000;

// A preferência fica no navegador. Há navegador que bloqueia o armazenamento e dá erro só de tocar nele: o som fica ligado e a
// escolha vale até a página recarregar.
function lerSom() {
  try {
    return window.localStorage.getItem(CHAVE_SOM) !== "0";
  } catch {
    return true;
  }
}
function guardarSom(ligado: boolean) {
  try {
    window.localStorage.setItem(CHAVE_SOM, ligado ? "1" : "0");
  } catch {
    // vale só nesta página
  }
}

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

/** Sino do cabeçalho: contagem de pendências (buscada no navegador, sem atrasar a página) e as mais graves. */
export function SinoPendencias() {
  const pathname = usePathname();
  const [resumo, setResumo] = React.useState<Resumo | null>(null);
  const [avisos, setAvisos] = React.useState<Aviso[]>([]);
  /** A última busca falhou: sem nada na tela, vira erro; com números na tela, eles são os de antes. */
  const [falhou, setFalhou] = React.useState(false);
  const [avisosFalharam, setAvisosFalharam] = React.useState(false);
  const [semLogin, setSemLogin] = React.useState(false);
  const semLoginRef = React.useRef(false);
  const [buscando, setBuscando] = React.useState(false);
  const resumoRef = React.useRef<Resumo | null>(null);
  const [aberto, setAberto] = React.useState(false);
  const ultima = React.useRef(0);
  // avisos que a tela já conhecia: só o que chega depois do primeiro carregamento toca o som
  const conhecidos = React.useRef<Set<string> | null>(null);
  // só aparece dentro do painel (fechado no servidor), então não há descompasso na hidratação
  const [somLigado, setSomLigado] = React.useState(lerSom);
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
    guardarSom(novo);
    if (novo) {
      destravarAudio();
      tocarSom(); // prévia do som ao ligar
    }
  };

  /** Avisos lidos agora (null = não deu: ficam os que já estavam). Toca o som se veio algum que a tela não conhecia, nunca no primeiro carregamento. */
  const receberAvisos = React.useCallback((lista: Aviso[] | null) => {
    setAvisosFalharam(!lista);
    if (!lista) return;
    const antes = conhecidos.current;
    conhecidos.current = new Set(lista.map((a) => a.id));
    if (antes && somRef.current && lista.some((a) => !antes.has(a.id))) tocarSom();
    setAvisos(lista);
  }, []);

  const marcarLogin = React.useCallback((venceu: boolean) => {
    semLoginRef.current = venceu;
    setSemLogin(venceu);
  }, []);

  /** Põe na tela o resultado de uma busca (null = a busca não chegou). */
  const receber = React.useCallback(
    (r: Resposta | typeof SEM_LOGIN | null) => {
      if (r) marcarLogin(r === SEM_LOGIN);
      if (!r || r === SEM_LOGIN) return setFalhou(true);
      receberAvisos(r.avisos);
      const { resumo: novo, desatualizado } = juntar(resumoRef.current, r);
      resumoRef.current = novo;
      setResumo(novo);
      setFalhou(desatualizado);
    },
    [receberAvisos, marcarLogin],
  );

  const tentarDeNovo = () => {
    setBuscando(true);
    void buscarResumo()
      .then(receber)
      .finally(() => setBuscando(false));
  };

  // ao trocar de página (depois de justificar, resolver…), a cada 5 min e quando a aba volta a ficar visível;
  // no máximo uma consulta por minuto. Os avisos têm consulta própria, leve, a cada 30 s com a aba visível. Com a aba escondida só
  // eles são lidos, a cada 5 min, para o som de aviso novo continuar tocando; as pendências (dezenas de consultas) esperam a volta.
  React.useEffect(() => {
    let vivo = true;
    const puxar = (forcar = false) => {
      if (!forcar && Date.now() - ultima.current < MINIMO) return;
      ultima.current = Date.now();
      void buscarResumo().then((r) => {
        if (!vivo) return;
        receber(r);
        if (!r) puxarAvisos(); // as pendências não vieram: os avisos podem vir
      });
    };
    const visivel = () => document.visibilityState === "visible";
    const puxarAvisos = () =>
      void buscarAvisos().then((r) => {
        if (!vivo) return;
        if (r === SEM_LOGIN) return marcarLogin(true);
        receberAvisos(r?.avisos ?? null);
        if (r && semLoginRef.current) puxar(true); // entrou de novo em outra aba
      });
    puxar();
    const ta = window.setInterval(() => {
      if (visivel()) puxarAvisos();
    }, INTERVALO_AVISOS);
    const t = window.setInterval(() => (visivel() ? puxar(true) : puxarAvisos()), INTERVALO);
    const voltar = () => {
      if (visivel()) puxar();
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
  }, [pathname, receberAvisos, receber, marcarLogin]);

  /** `ids` marca esses avisos; sem `ids`, marca todos os não lidos da pessoa (inclusive os que a lista não mostra). */
  const marcarLidos = (ids?: string[]) => {
    const tirados = avisos.filter((a) => !ids || ids.includes(a.id));
    setAvisos(avisos.filter((a) => !tirados.includes(a)));
    void fetch("/api/avisos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ids ? { ids } : { todos: true }) })
      .catch(() => null)
      .then((r) => {
        if (r?.ok) return;
        // não marcou: o aviso volta para a lista
        setAvisos((agora) => [...tirados, ...agora.filter((a) => !tirados.some((t) => t.id === a.id))]);
        if (r?.status === 401) marcarLogin(true);
        else avisar("Não consegui marcar como lido", { tom: "perigo", descricao: "Tente de novo em instantes." });
      });
  };

  const pendencias = resumo?.total ?? 0;
  const total = pendencias + avisos.length;
  const urgente = !!resumo?.criticas || avisos.some((a) => a.severidade === "critico" || a.severidade === "alto");
  const partes = [avisos.length ? `${avisos.length} ${avisos.length === 1 ? "aviso" : "avisos"}` : "", pendencias ? `${pendencias} ${pendencias === 1 ? "pendência" : "pendências"}` : ""].filter(Boolean);
  const semPendencias = !resumo || resumo.estado === "erro"; // nada consultado: não dá para dizer quantas são
  const incompleto = resumo?.estado === "parcial";
  const rotulo = semLogin
    ? "Pendências: seu login venceu"
    : semPendencias
      ? [...partes, falhou || resumo ? "Pendências: não deu para consultar" : ""].filter(Boolean).join(". ") || "Pendências"
      : [partes.join(" e ") || (incompleto ? "Nenhuma pendência encontrada" : "Nenhuma pendência"), incompleto ? "verificação incompleta" : ""].filter(Boolean).join(", ");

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
          <Popover.Popup className="flex max-h-[min(var(--available-height),42rem)] w-[min(22rem,calc(100vw-2rem))] origin-(--transform-origin) flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg transition-[opacity,transform] duration-150 outline-none data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
            {semLogin && (
              <p role="alert" className="flex items-start gap-2 border-b bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  Seu login venceu. {!semPendencias && "O que aparece aqui é da última consulta. "}
                  <EntrarDeNovo />
                </span>
              </p>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {avisosFalharam && !semLogin && (
                <p role="status" className="flex items-start gap-2 border-b bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  Não consegui ler os avisos agora{avisos.length ? ": estes são os da última leitura" : ""}. Tento de novo sozinho em instantes.
                </p>
              )}
              {avisos.length > 0 && (
                <div className="border-b">
                  <div className="flex items-center justify-between px-4 pt-3 pb-1">
                    <span className="text-sm font-semibold">Avisos</span>
                    <button type="button" onClick={() => marcarLidos()} className="text-xs text-fct-tinta underline">
                      marcar todos como lidos
                    </button>
                  </div>
                  <ul className="pb-1">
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
              {!semLogin && (incompleto || (falhou && resumo && !semPendencias)) && (
                <div role="status" className="flex items-start gap-2 border-b bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <p className="flex-1">
                    {falhou ? "Não deu para atualizar agora: estes são os números da última consulta." : `Não consegui verificar ${textoAreasComFalha(resumo.falhas)}. A lista pode estar incompleta.`}{" "}
                    <button type="button" onClick={tentarDeNovo} disabled={buscando} className="font-medium underline underline-offset-2">
                      {buscando ? "consultando…" : "tentar de novo"}
                    </button>
                  </p>
                </div>
              )}
              {!resumo && !falhou ? (
                <div className="space-y-2 p-4" role="status" aria-label="Consultando as pendências">
                  <div className="esqueleto h-4 w-3/4" />
                  <div className="esqueleto h-4 w-2/3" />
                  <div className="esqueleto h-4 w-1/2" />
                </div>
              ) : semLogin && semPendencias ? (
                <p className="px-4 py-5 text-sm text-muted-foreground">Entre de novo para ver as pendências.</p>
              ) : !resumo || semPendencias ? (
                <div role="alert" className="space-y-2 px-4 py-5 text-sm">
                  <p className="flex items-start gap-2">
                    <CloudOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                    Não consegui consultar as pendências. Isso não quer dizer que esteja tudo em dia.
                  </p>
                  <button type="button" onClick={tentarDeNovo} disabled={buscando} className="ml-6 font-medium text-fct-tinta underline underline-offset-2">
                    {buscando ? "Consultando…" : "Tentar de novo"}
                  </button>
                </div>
              ) : resumo.itens.length === 0 && incompleto ? (
                <p className="px-4 py-5 text-sm text-muted-foreground">Nenhuma pendência no que deu para verificar.</p>
              ) : resumo.itens.length === 0 ? (
                <p className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
                  <CircleCheckBig className="size-4 text-emerald-600" aria-hidden />
                  Nenhuma pendência nos módulos que você usa.
                </p>
              ) : (
                <ul className="py-1">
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
            </div>
            <Link
              href="/pendencias"
              onClick={() => setAberto(false)}
              className="flex shrink-0 items-center justify-center gap-1 rounded-b-xl border-t px-4 py-2.5 text-sm font-medium transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted/60"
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
