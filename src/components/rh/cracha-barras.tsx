"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { desenhoCracha, type DesenhoCracha } from "@/lib/rh/cracha";

/** Pontos por módulo na imagem baixada: cerca de 1.400 px de largura, para imprimir sem borrar. */
const ESCALA = 12;
const FONTE = "Arial, Helvetica, sans-serif";

function baixarImagem(d: DesenhoCracha, codigo: string): Promise<boolean> {
  const tela = document.createElement("canvas");
  tela.width = d.largura * ESCALA;
  tela.height = d.altura * ESCALA;
  const c = tela.getContext("2d");
  if (!c) return Promise.resolve(false);
  c.fillStyle = "#fff";
  c.fillRect(0, 0, tela.width, tela.height);
  c.fillStyle = "#000";
  for (const b of d.barras) c.fillRect(b.x * ESCALA, 3 * ESCALA, b.w * ESCALA, b.h * ESCALA);
  c.font = `${d.tamanhoTexto * ESCALA}px ${FONTE}`;
  c.textAlign = "center";
  for (const t of d.textos) c.fillText(t.texto, t.x * ESCALA, (t.y + 3) * ESCALA);
  return new Promise((ok) =>
    tela.toBlob((imagem) => {
      if (!imagem) return ok(false);
      const url = URL.createObjectURL(imagem);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cracha-${codigo}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      ok(true);
    }, "image/png"),
  );
}

/** Código de barras do crachá com o botão de baixar a imagem. Código incompleto ou inválido não desenha nada. */
export function CrachaBarras({ codigo }: { codigo: string }) {
  const [falhou, setFalhou] = useState(false);
  const d = desenhoCracha(codigo);
  if (!d) return null;
  return (
    <div className="grid justify-items-start gap-2">
      <svg viewBox={`0 0 ${d.largura} ${d.altura}`} className="w-60 max-w-full rounded-lg border bg-white" role="img" aria-label={`Código de barras ${codigo}`}>
        {d.barras.map((b) => (
          <rect key={b.x} x={b.x} y={3} width={b.w} height={b.h} fill="#000" shapeRendering="crispEdges" />
        ))}
        {d.textos.map((t) => (
          <text key={t.x} x={t.x} y={t.y + 3} fontSize={d.tamanhoTexto} fontFamily={FONTE} textAnchor="middle" fill="#000">
            {t.texto}
          </text>
        ))}
      </svg>
      <Button type="button" size="sm" variant="outline" onClick={async () => setFalhou(!(await baixarImagem(d, codigo)))}>
        <Download className="size-4" aria-hidden /> Salvar em alta resolução
      </Button>
      {falhou && (
        <p role="alert" className="text-xs font-medium text-destructive">
          Não consegui gerar a imagem neste navegador.
        </p>
      )}
    </div>
  );
}
