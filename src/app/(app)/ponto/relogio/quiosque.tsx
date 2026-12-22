"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { CircleCheck, Delete, Expand, Fingerprint, Shrink, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TIPO_MARCACAO_LABEL, TIPOS_NORMAIS, type TipoMarcacao } from "@/lib/ponto/calculo";
import { esperarDedo, identificarDigital as identificarNoLeitor, parearLeitor, verLeitor, VERSAO_SO_DEDO } from "@/lib/ponto/leitor-digital";
import { cn } from "@/lib/utils";
import { ICONE_TIPO_CLIENTE } from "../_ui/icones-tipo";
import { RelogioDigital } from "../_ui/relogio-digital";
import type { Identificado, LeituraAberta, PessoaNoRelogio, ResultadoRegistro } from "../registrar/actions";
import type { LeitorGarantido } from "./actions";

type Props = {
  filial: { id: string; codigo: string; nome: string };
  identificar: (filial: string, matricula: string) => Promise<Identificado>;
  registrar: (employeeId: string, pin: string, tipo: string | null, filial: string) => Promise<ResultadoRegistro>;
  iniciarLeitura: (filial: string, leitorId: string) => Promise<LeituraAberta>;
  identificarDigital: (desafio: string, employeeId: string, dedo: number, assinatura: string) => Promise<Identificado>;
  registrarDigital: (desafio: string, dedo: number, assinatura: string, tipo: string | null) => Promise<ResultadoRegistro>;
  garantirLeitor: (filial: string, leitorId: string | null) => Promise<LeitorGarantido>;
};

type Etapa = "dedo" | "matricula" | "quem" | "pin" | "tipo" | "ok";
type Prova = { desafio: string; dedo: number; assinatura: string };
type EstadoLeitor = { id: string | null; versao: number };

const OCIOSO_MS = 30_000;
const CONFIRMACAO_MS = 6_000;
/** Depois de um erro, o tempo para a pessoa ler e tirar o dedo. */
const PAUSA_ERRO_MS = 2_500;
const PAUSA_TELA_ESCONDIDA_MS = 1_000;
const CONFERIR_LEITOR_MS = 30_000;

const pausa = (ms: number) => new Promise((fim) => setTimeout(fim, ms));

function AvisoErro({ texto }: { texto: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-left text-sm text-red-800">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      {texto}
    </p>
  );
}

/** Relógio da filial: dedo → tipo → confirmação. Sem leitor pronto, ou por escolha da pessoa: matrícula → PIN → tipo. Volta ao início sozinho. */
export function Quiosque({ filial, identificar, registrar, iniciarLeitura, identificarDigital, registrarDigital, garantirLeitor }: Props) {
  const [etapa, setEtapa] = useState<Etapa>("matricula");
  const [digitos, setDigitos] = useState("");
  const [pessoa, setPessoa] = useState<PessoaNoRelogio | null>(null);
  /** a matrícula digitada é de mais de uma pessoa */
  const [opcoes, setOpcoes] = useState<PessoaNoRelogio[]>([]);
  const [pin, setPin] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Extract<ResultadoRegistro, { ok: true }> | null>(null);
  const [pendente, iniciar] = useTransition();
  const [telaCheia, setTelaCheia] = useState(false);
  const [leitor, setLeitor] = useState<EstadoLeitor | null>(null);
  const [avisoLeitor, setAvisoLeitor] = useState<string | null>(null);
  const [conferindo, setConferindo] = useState(false);
  const [prova, setProva] = useState<Prova | null>(null);
  const ocioso = useRef<ReturnType<typeof setTimeout> | null>(null);

  // só com o programa novo e ativado dá para descobrir a pessoa pelo dedo
  const leitorDoDedo = leitor?.id && leitor.versao >= VERSAO_SO_DEDO ? leitor.id : null;
  const inicio: Etapa = leitorDoDedo ? "dedo" : "matricula";

  const reiniciar = useCallback(() => {
    setProva(null);
    setEtapa(inicio);
    setDigitos("");
    setPin("");
    setPessoa(null);
    setOpcoes([]);
    setResultado(null);
  }, [inicio]);

  // o computador pode ligar antes do programa ou do leitor: sem leitor pronto, confere de tempos em tempos.
  // Com o programa no ar, o leitor se ativa sozinho para esta filial, sem código.
  useEffect(() => {
    if (leitorDoDedo) return;
    let vale = true;
    const conferir = async () => {
      const r = await verLeitor();
      if (!vale) return;
      if (!r.leitor) {
        setLeitor(null);
        return;
      }
      const versao = r.versao ?? 1;
      if (versao < VERSAO_SO_DEDO) {
        setLeitor({ id: r.leitorId ?? null, versao });
        return;
      }
      try {
        const g = await garantirLeitor(filial.id, r.leitorId ?? null);
        if (!vale) return;
        if (!g.ok) {
          setAvisoLeitor(g.erro);
          setLeitor({ id: null, versao });
          return;
        }
        if (g.segredo) await parearLeitor(g.id, g.segredo);
        if (!vale) return;
        setAvisoLeitor(null);
        setLeitor({ id: g.id, versao });
        setEtapa((e) => (e === "matricula" ? "dedo" : e));
      } catch (falha) {
        if (vale) setAvisoLeitor(falha instanceof Error ? falha.message : "Não consegui ativar o leitor neste computador.");
      }
    };
    void conferir();
    const t = setInterval(conferir, CONFERIR_LEITOR_MS);
    return () => {
      vale = false;
      clearInterval(t);
    };
  }, [leitorDoDedo, filial.id, garantirLeitor]);

  // fica esperando o dedo enquanto esta tela estiver aberta; a espera é só com o programa do leitor, o servidor entra quando há dedo
  useEffect(() => {
    if (etapa !== "dedo" || !leitorDoDedo) return;
    let vale = true;
    void (async () => {
      while (vale) {
        // com a tela escondida, deixa o leitor livre (para cadastrar digital em outra aba, por exemplo)
        if (document.visibilityState !== "visible") {
          await pausa(PAUSA_TELA_ESCONDIDA_MS);
          continue;
        }
        try {
          const lido = await esperarDedo();
          if (!vale) return;
          if (!lido) {
            setErro(null);
            continue;
          }
          setConferindo(true);
          setErro(null);
          const aberta = await iniciarLeitura(filial.id, leitorDoDedo);
          if (!aberta.ok) throw new Error(aberta.erro);
          const achada = await identificarNoLeitor(aberta);
          const quem = await identificarDigital(aberta.desafio, achada.employee, achada.dedo, achada.assinatura);
          if (!quem.ok) throw new Error(quem.erro);
          if (!vale) return;
          setConferindo(false);
          setPessoa(quem);
          setProva({ desafio: aberta.desafio, dedo: achada.dedo, assinatura: achada.assinatura });
          setEtapa("tipo");
          return;
        } catch (falha) {
          if (!vale) return;
          setConferindo(false);
          setErro(falha instanceof Error ? falha.message : "Não consegui conferir a digital. Tente de novo.");
          await pausa(PAUSA_ERRO_MS);
        }
      }
    })();
    return () => {
      vale = false;
      setConferindo(false);
    };
  }, [etapa, leitorDoDedo, filial.id, iniciarLeitura, identificarDigital]);

  // volta ao início depois de um tempo parado (ou da confirmação)
  useEffect(() => {
    if (ocioso.current) clearTimeout(ocioso.current);
    if (etapa === inicio && !digitos) return;
    ocioso.current = setTimeout(
      () => {
        reiniciar();
        setErro(null);
      },
      etapa === "ok" ? CONFIRMACAO_MS : OCIOSO_MS,
    );
    return () => {
      if (ocioso.current) clearTimeout(ocioso.current);
    };
  }, [etapa, inicio, digitos, pin, reiniciar]);

  useEffect(() => {
    const f = () => setTelaCheia(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);

  const usarMatricula = useCallback(() => {
    setErro(null);
    setEtapa("matricula");
  }, []);

  const escolher = useCallback(
    (p: PessoaNoRelogio) => {
      if (!p.temPin) {
        setErro(p.temDigital ? (leitorDoDedo ? `${p.nome}, você ainda não tem PIN. Bata o ponto com o dedo no leitor.` : `${p.nome}, o leitor de digital não está pronto neste computador e você ainda não tem PIN. Chame o gestor.`) : `${p.nome}, você ainda não tem PIN. Peça ao gestor para cadastrar (ou cadastre em “Meu ponto”).`);
        setDigitos("");
        setEtapa("matricula");
        return;
      }
      setPessoa(p);
      setEtapa("pin");
    },
    [leitorDoDedo],
  );

  const confirmarMatricula = useCallback(() => {
    if (!digitos) return;
    setErro(null);
    iniciar(async () => {
      const r = await identificar(filial.id, digitos);
      if (!r.ok) {
        setErro(r.erro);
        setDigitos("");
        return;
      }
      if (r.repetidas) {
        setOpcoes(r.repetidas);
        setEtapa("quem");
        return;
      }
      escolher(r);
    });
  }, [digitos, escolher, filial.id, identificar]);

  const confirmarPin = useCallback(() => {
    if (pin.length < 4) return;
    setErro(null);
    setEtapa("tipo");
  }, [pin]);

  const registrarTipo = useCallback(
    (tipo: TipoMarcacao) => {
      if (!pessoa) return;
      setErro(null);
      iniciar(async () => {
        // a filial do relógio vai junto: o pessoal do escritório bate o ponto em qualquer filial
        const r = prova ? await registrarDigital(prova.desafio, prova.dedo, prova.assinatura, tipo) : await registrar(pessoa.id, pin, tipo, filial.id);
        setProva(null);
        if (r.ok) {
          setResultado(r);
          setEtapa("ok");
          return;
        }
        setErro(r.erro);
        setPin("");
        const errouPin = !prova && /PIN/i.test(r.erro) && !/bloqueado/i.test(r.erro);
        setEtapa(errouPin ? "pin" : inicio);
        if (!errouPin) {
          setDigitos("");
          setPessoa(null);
        }
      });
    },
    [inicio, pessoa, pin, prova, registrar, registrarDigital, filial.id],
  );

  const tecla = useCallback(
    (t: string) => {
      if (pendente || (etapa !== "matricula" && etapa !== "pin")) return;
      const valor = etapa === "matricula" ? digitos : pin;
      const set = etapa === "matricula" ? setDigitos : setPin;
      const max = etapa === "matricula" ? 12 : 6;
      if (t === "apagar") set(valor.slice(0, -1));
      else if (t === "ok") (etapa === "matricula" ? confirmarMatricula : confirmarPin)();
      else if (/^\d$/.test(t) && valor.length < max) set(valor + t);
    },
    [confirmarMatricula, confirmarPin, digitos, etapa, pendente, pin],
  );

  // teclado físico (fora de campos de texto: a senha de "Sair do relógio" não vira matrícula)
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [role=dialog]")) return;
      if (e.key >= "0" && e.key <= "9") tecla(e.key);
      else if (e.key === "Backspace") tecla("apagar");
      else if (e.key === "Enter") tecla("ok");
      else if (e.key === "Escape") reiniciar();
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [tecla, reiniciar]);

  const alternarTelaCheia = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };

  const primeiroNome = pessoa?.nome.split(" ")[0];

  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-5 rounded-2xl border bg-card px-5 py-6 shadow-sm">
      <div className="flex w-full items-center justify-between gap-2">
        <p className="text-sm font-medium">
          <span className="font-mono text-fct-tinta">{filial.codigo}</span> {filial.nome}
        </p>
        <Button type="button" size="icon-sm" variant="ghost" onClick={alternarTelaCheia} aria-label={telaCheia ? "Sair da tela cheia" : "Tela cheia"}>
          {telaCheia ? <Shrink aria-hidden /> : <Expand aria-hidden />}
        </Button>
      </div>
      <RelogioDigital grande />

      {etapa === "ok" && resultado ? (
        <div role="status" className="flex w-full flex-col items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-8 text-center text-emerald-900">
          <CircleCheck className="size-14 text-emerald-600" aria-hidden />
          <p className="text-2xl font-semibold">{resultado.texto}</p>
          <p className="text-lg">{resultado.nome}</p>
          <p className="text-xs text-emerald-800">Comprovante nº {resultado.nsr}</p>
          <Button variant="outline" onClick={reiniciar} className="mt-2">
            Próximo
          </Button>
        </div>
      ) : etapa === "dedo" ? (
        <div className="w-full space-y-3 text-center">
          <div className="flex flex-col items-center gap-3 rounded-xl border bg-background px-5 py-10" role="status">
            <Fingerprint className="size-20 text-fct-red motion-safe:animate-pulse" aria-hidden />
            <p className="text-xl font-medium">{conferindo ? "Conferindo a digital…" : "Coloque o dedo no leitor"}</p>
          </div>
          {erro && <AvisoErro texto={erro} />}
          <Button type="button" variant="ghost" className="w-full" onClick={usarMatricula}>
            Usar a matrícula e o PIN
          </Button>
        </div>
      ) : etapa === "quem" ? (
        <div className="w-full space-y-3 text-center">
          <p className="text-lg">Esta matrícula é de mais de uma pessoa. Quem é você?</p>
          <div className="grid gap-2">
            {opcoes.map((p) => (
              <Button key={p.id} type="button" size="lg" variant="outline" onClick={() => escolher(p)} className="h-auto min-h-16 text-base whitespace-normal">
                {p.nome}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Avise o RH: cada pessoa precisa ter a sua matrícula.</p>
          <Button type="button" variant="ghost" className="w-full" onClick={reiniciar}>
            Cancelar
          </Button>
        </div>
      ) : etapa === "tipo" && pessoa ? (
        <div className="w-full space-y-3">
          <p className="text-center text-lg">
            Olá, <strong>{primeiroNome}</strong>! O que você vai registrar?
          </p>
          {pessoa.ultima && <p className="text-center text-xs text-muted-foreground">Última marcação: {pessoa.ultima}</p>}
          <div className="grid grid-cols-2 gap-2">
            {[...TIPOS_NORMAIS, ...pessoa.tiposExtra].map((t) => {
              const Icone = ICONE_TIPO_CLIENTE[t];
              const sugerido = t === pessoa.sugestao;
              return (
                <Button key={t} type="button" size="lg" variant={sugerido ? "default" : "outline"} disabled={pendente} onClick={() => registrarTipo(t)} className={cn("h-20 flex-col gap-1 text-base", sugerido && "ring-2 ring-offset-2")}>
                  <Icone className="size-6" aria-hidden />
                  {TIPO_MARCACAO_LABEL[t]}
                </Button>
              );
            })}
          </div>
          <Button type="button" variant="ghost" className="w-full" onClick={reiniciar}>
            {prova ? `Não sou ${primeiroNome}` : "Cancelar"}
          </Button>
        </div>
      ) : (
        <div className="w-full space-y-4">
          <div className="text-center">
            <p className="text-sm text-muted-foreground">{etapa === "matricula" ? "Digite sua matrícula" : `${primeiroNome}, digite seu PIN`}</p>
            <p className="mt-2 flex h-12 items-center justify-center rounded-xl border bg-background text-3xl font-semibold tracking-[0.3em] tabular-nums" aria-live="polite">
              {etapa === "matricula" ? digitos || <span className="text-muted-foreground/40">——</span> : "•".repeat(pin.length) || <span className="text-muted-foreground/40">••••</span>}
            </p>
          </div>
          {erro && <AvisoErro texto={erro} />}
          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "apagar", "0", "ok"].map((t) => (
              <Button
                key={t}
                type="button"
                variant={t === "ok" ? "default" : "outline"}
                disabled={pendente}
                onClick={() => tecla(t)}
                className="h-16 text-2xl font-semibold"
                aria-label={t === "apagar" ? "Apagar" : t === "ok" ? "Confirmar" : t}
              >
                {t === "apagar" ? <Delete className="size-6" aria-hidden /> : t === "ok" ? (pendente ? "…" : "OK") : t}
              </Button>
            ))}
          </div>
          {etapa === "pin" ? (
            <Button type="button" variant="ghost" className="w-full" onClick={reiniciar}>
              Não sou {primeiroNome}
            </Button>
          ) : (
            leitorDoDedo && (
              <Button type="button" variant="ghost" className="w-full" onClick={reiniciar}>
                <Fingerprint aria-hidden /> Voltar para o dedo
              </Button>
            )
          )}
        </div>
      )}
      {etapa === "matricula" && avisoLeitor && <p className="text-center text-xs text-amber-700">{avisoLeitor}</p>}
      {etapa === "matricula" && leitor?.id && !leitorDoDedo && <p className="text-center text-xs text-amber-700">O programa do leitor deste computador está desatualizado: instale a versão nova para bater o ponto só com o dedo.</p>}
      <p className="text-center text-xs text-muted-foreground">Data, hora, filial e aparelho ficam gravados. 5 PINs errados bloqueiam por 15 minutos.</p>
    </div>
  );
}
