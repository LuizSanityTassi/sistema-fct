"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Flashlight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { bipe } from "./ui";

type ZXingLib = {
  BarcodeFormat: Record<string, unknown>;
  DecodeHintType: Record<string, unknown>;
  BrowserMultiFormatReader: new (hints: Map<unknown, unknown>, intervalo: number) => {
    decodeFromVideoElementContinuously: (v: HTMLVideoElement, cb: (r: { getText(): string } | null) => void) => void;
    reset: () => void;
  };
};
type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorCtor = { new (o: { formats: string[] }): Detector; getSupportedFormats: () => Promise<string[]> };

function carregarZxing(): Promise<ZXingLib> {
  const w = window as unknown as { ZXing?: ZXingLib };
  if (w.ZXing) return Promise.resolve(w.ZXing);
  return new Promise((ok, falha) => {
    const s = document.createElement("script");
    s.src = "/vendor/zxing.min.js";
    s.onload = () => (w.ZXing ? ok(w.ZXing) : falha(new Error("leitor não carregou")));
    s.onerror = () => falha(new Error("leitor não carregou"));
    document.head.appendChild(s);
  });
}

export type RetornoCamera = { ok: boolean; texto: string } | null;

/**
 * Câmera do celular lendo código de barras: o leitor nativo do navegador (Android/Chrome) ou o ZXing (iPhone).
 * `aoLer` devolve o que mostrar sobre a imagem. Pausa enquanto `pausado` (uma confirmação aberta).
 */
export function CameraLeitor({ aoLer, desabilitado, pausado }: { aoLer: (codigo: string) => RetornoCamera; desabilitado?: boolean; pausado?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const zx = useRef<{ reset: () => void } | null>(null);
  const ultimo = useRef({ c: "", t: 0 });
  const pausadoRef = useRef(pausado);
  const aoLerRef = useRef(aoLer);
  const [ligada, setLigada] = useState(false);
  const [msg, setMsg] = useState("");
  const [lanterna, setLanterna] = useState<boolean | null>(null);
  const [flash, setFlash] = useState<"ok" | "bad" | null>(null);

  useEffect(() => {
    pausadoRef.current = pausado;
    aoLerRef.current = aoLer;
  });

  const fechar = useCallback((manterMsg = false) => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    try {
      zx.current?.reset();
    } catch {
      /* já parado */
    }
    zx.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setLigada(false);
    setLanterna(null);
    if (!manterMsg) setMsg("");
  }, []);

  useEffect(() => {
    const esconder = () => {
      if (document.hidden && stream.current) fechar();
    };
    document.addEventListener("visibilitychange", esconder);
    return () => {
      document.removeEventListener("visibilitychange", esconder);
      fechar();
    };
  }, [fechar]);

  useEffect(() => {
    if (desabilitado && stream.current) fechar();
  }, [desabilitado, fechar]);

  function leu(c: string) {
    if (pausadoRef.current) return;
    c = String(c).trim();
    const agora = Date.now();
    if (c === ultimo.current.c && agora - ultimo.current.t < 2500) {
      ultimo.current.t = agora; // o mesmo produto parado na frente da câmera
      return;
    }
    if (agora - ultimo.current.t < 700) return;
    ultimo.current = { c, t: agora };
    const r = aoLerRef.current(c);
    if (!r) return;
    setFlash(r.ok ? "ok" : "bad");
    setTimeout(() => setFlash(null), 600);
    setMsg(r.texto);
  }

  async function abrir() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setMsg("O navegador só libera a câmera em site seguro (https).");
      return;
    }
    bipe(true, true);
    setMsg("Abrindo a câmera…");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      stream.current = s;
      const v = video.current!;
      v.srcObject = s;
      await v.play();
      setLigada(true);
      const track = s.getVideoTracks()[0];
      try {
        const cap = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };
        if (cap.torch) setLanterna(false);
        if (cap.focusMode?.includes("continuous")) await track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] });
      } catch {
        /* sem foco automático */
      }
      setMsg("Aponte a linha vermelha para o código de barras");
      const BD = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
      let nativo = false;
      if (BD) {
        try {
          nativo = (await BD.getSupportedFormats()).includes("ean_13");
        } catch {
          nativo = false;
        }
      }
      if (nativo && BD) {
        const det = new BD({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "data_matrix", "qr_code"] });
        let ocupado = false;
        timer.current = setInterval(async () => {
          if (ocupado) return;
          ocupado = true;
          try {
            const r = await det.detect(v);
            if (r[0]) leu(r[0].rawValue);
          } catch {
            /* quadro ruim */
          }
          ocupado = false;
        }, 120);
      } else {
        const Z = await carregarZxing();
        const F = Z.BarcodeFormat;
        const dicas = new Map<unknown, unknown>();
        dicas.set(Z.DecodeHintType.TRY_HARDER, true);
        dicas.set(Z.DecodeHintType.POSSIBLE_FORMATS, [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39, F.ITF, F.DATA_MATRIX, F.QR_CODE]);
        const leitor = new Z.BrowserMultiFormatReader(dicas, 150);
        zx.current = leitor;
        leitor.decodeFromVideoElementContinuously(v, (r) => {
          if (r) leu(r.getText());
        });
      }
    } catch (err) {
      const e = err as { name?: string; message?: string };
      setMsg(e.name === "NotAllowedError" ? "Permissão da câmera negada. Libere a câmera nas configurações do navegador e tente de novo." : "Não foi possível abrir a câmera: " + (e.message ?? ""));
      fechar(true);
    }
  }

  async function alternarLanterna() {
    try {
      const novo = !lanterna;
      await stream.current?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: novo } as MediaTrackConstraintSet] });
      setLanterna(novo);
    } catch {
      setMsg("Lanterna não suportada neste aparelho.");
    }
  }

  return (
    <div>
      <div
        className={cn(
          "relative aspect-[4/3] overflow-hidden rounded-xl bg-neutral-900 ring-4 ring-transparent transition-shadow sm:aspect-video",
          flash === "ok" && "ring-emerald-500",
          flash === "bad" && "ring-red-500",
        )}
      >
        <video ref={video} playsInline muted className={cn("size-full object-cover", !ligada && "invisible")} />
        {ligada && <div className="pointer-events-none absolute inset-x-[8%] top-1/2 h-0.5 -translate-y-1/2 bg-red-500 shadow-[0_0_8px_rgba(239,68,68,.9)]" />}
        {!ligada && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-white">
            <Button type="button" size="lg" onClick={() => void abrir()} disabled={desabilitado}>
              <Camera data-icon="inline-start" />
              Ligar câmera e começar a bipar
            </Button>
            <p className="max-w-xs text-xs opacity-80">Na primeira vez o navegador pede permissão da câmera: toque em Permitir.</p>
          </div>
        )}
        {msg && <div className="absolute inset-x-0 bottom-0 bg-black/60 px-3 py-2 text-center text-sm font-medium text-white">{msg}</div>}
      </div>
      {ligada && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => fechar()}>
            <X data-icon="inline-start" />
            Desligar câmera
          </Button>
          {lanterna != null && (
            <Button type="button" variant="outline" size="sm" onClick={() => void alternarLanterna()}>
              <Flashlight data-icon="inline-start" />
              {lanterna ? "Apagar lanterna" : "Lanterna"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
