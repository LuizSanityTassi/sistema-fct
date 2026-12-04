// Desenho do organograma (caixas ligadas por linhas), sem estado: serve para a tela, para a prévia do editor e para
// imprimir. Filhos que são todos "folha" (sem ninguém embaixo) e passam de 3 ficam empilhados, para a árvore não ficar
// larga demais (ex.: as lojas de uma regional).
import { filhosPorPai, type NoOrg } from "@/lib/rh/organograma";

const MAX_NOMES = 6;

export const CSS_ORGANOGRAMA = `
.org{--linha:#9ca3af;font-size:12px;color:#161213;width:max-content;margin:0 auto;padding:8px}
.org ul{display:flex;justify-content:center;margin:0;padding:20px 0 0;position:relative}
.org>ul{padding-top:0}
.org li{list-style:none;text-align:center;position:relative;padding:20px 5px 0;display:flex;flex-direction:column;align-items:center}
.org>ul>li{padding-top:0}
.org li::before,.org li::after{content:"";position:absolute;top:0;right:50%;width:50%;height:20px;border-top:2px solid var(--linha)}
.org li::after{right:auto;left:50%;border-left:2px solid var(--linha)}
.org li:only-child::before,.org li:only-child::after{display:none}
.org li:only-child{padding-top:0}
.org li:first-child::before,.org li:last-child::after{border:0 none}
.org li:last-child::before{border-right:2px solid var(--linha);border-radius:0 6px 0 0}
.org li:first-child::after{border-radius:6px 0 0 0}
.org ul ul::before{content:"";position:absolute;top:0;left:50%;height:20px;border-left:2px solid var(--linha)}
.org .cx{display:inline-block;min-width:120px;max-width:210px;border:1.5px solid #161213;border-top:5px solid #E30613;border-radius:8px;background:#fff;padding:6px 8px;box-shadow:0 1px 2px rgba(0,0,0,.08);-webkit-print-color-adjust:exact;print-color-adjust:exact}
.org .cx.raiz{border-top-color:#161213;background:#FFF8D6}
.org .cx b{display:block;font-size:12.5px;line-height:1.2;font-weight:800;text-transform:uppercase;letter-spacing:.01em}
.org .cx span{display:block;font-size:11px;line-height:1.25;color:#374151;margin-top:2px}
.org .cx span.alerta{color:#b91c1c;text-decoration:line-through}
.org .cx i{display:block;font-style:normal;font-size:10.5px;color:#6b7280;margin-top:2px}
.org .pilha{display:flex;flex-direction:column;gap:6px;align-items:center;padding-top:20px;position:relative}
.org .pilha::before{content:"";position:absolute;top:0;left:50%;height:100%;border-left:2px dashed var(--linha)}
.org .pilha .cx{position:relative}
`;

function Caixa({ no, raiz, alertas }: { no: NoOrg; raiz: boolean; alertas?: ReadonlySet<string> }) {
  const extra = no.pessoas.length - MAX_NOMES;
  return (
    <div className={raiz ? "cx raiz" : "cx"}>
      <b>{no.titulo || "(sem título)"}</b>
      {no.pessoas.slice(0, MAX_NOMES).map((p) => (
        <span key={p.id} className={alertas?.has(p.id) ? "alerta" : undefined} title={[p.cargo, p.filial].filter(Boolean).join(" · ") || undefined}>
          {p.nome}
        </span>
      ))}
      {extra > 0 && <i>+{extra} pessoa(s)</i>}
      {no.pessoas.length === 0 && <i>vago</i>}
    </div>
  );
}

export function GraficoOrganograma({ nos, alertas, zoom = 1 }: { nos: NoOrg[]; alertas?: ReadonlySet<string>; zoom?: number }) {
  const filhos = filhosPorPai(nos);
  const ramo = (n: NoOrg, raiz: boolean): React.ReactNode => {
    const fs = filhos.get(n.id) ?? [];
    const empilhar = fs.length > 3 && fs.every((f) => !(filhos.get(f.id) ?? []).length);
    return (
      <li key={n.id}>
        <Caixa no={n} raiz={raiz} alertas={alertas} />
        {fs.length > 0 &&
          (empilhar ? (
            <div className="pilha">
              {fs.map((f) => (
                <Caixa key={f.id} no={f} raiz={false} alertas={alertas} />
              ))}
            </div>
          ) : (
            <ul>{fs.map((f) => ramo(f, false))}</ul>
          ))}
      </li>
    );
  };
  return (
    <div className="org" style={zoom !== 1 ? { zoom } : undefined}>
      <ul>{(filhos.get(null) ?? []).map((r) => ramo(r, true))}</ul>
    </div>
  );
}
