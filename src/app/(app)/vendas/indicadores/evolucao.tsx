// Evolução mês a mês (servidor, SVG puro): colunas da venda e a linha da margem %, como no painel da NGV.
import { cn } from "cn";
import { decimal, moeda, pct } from "../comum";

export type PontoEvolucao = { mes: string; rotulo: string; venda: number; margemPct: number | null; parcial: boolean };

const curto = (v: number) => (v >= 1e6 ? `${decimal(v / 1e6, 1)} mi` : v >= 1e3 ? `${decimal(v / 1e3, 0)} mil` : decimal(v, 0));

export function EvolucaoClick({ pontos, selecionado }: { pontos: PontoEvolucao[]; selecionado: string }) {
  const L = 1000;
  const A = 300;
  const topo = 34; // espaço da linha da margem e dos rótulos
  const base = A - 28; // espaço dos meses
  const k = Math.max(1, pontos.length);
  const passo = L / k;
  const larg = Math.min(30, passo * 0.62);
  const maxV = Math.max(1, ...pontos.map((p) => p.venda)) * 1.08;
  const yV = (v: number) => base - (v / maxV) * (base - topo - 40);
  const ms = pontos.map((p) => p.margemPct).filter((m): m is number => m !== null);
  const minM = ms.length ? Math.min(...ms) - 1 : 0;
  const maxM = ms.length ? Math.max(...ms) + 1 : 1;
  const yM = (m: number) => topo + 4 + (1 - (m - minM) / Math.max(0.5, maxM - minM)) * 60;
  const cx = (i: number) => passo * i + passo / 2;
  const linha = pontos
    .map((p, i) => (p.margemPct === null ? null : `${cx(i).toFixed(1)},${yM(p.margemPct).toFixed(1)}`))
    .filter(Boolean)
    .map((xy, i) => `${i ? "L" : "M"}${xy}`)
    .join(" ");
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-4 text-xs text-muted-foreground" aria-hidden>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-sky-600/70" />
          Venda
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-fct-red" />
          Mês escolhido
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-amber-600" />
          Margem %
        </span>
      </div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${L} ${A}`} className="h-auto w-full min-w-[640px]" role="img" aria-label="Venda e margem mês a mês">
          <line x1="0" x2={L} y1={base} y2={base} stroke="currentColor" className="text-border" strokeWidth="1" />
          {pontos.map((p, i) => {
            const y = yV(p.venda);
            const sel = p.mes === selecionado;
            return (
              <g key={p.mes}>
                <title>{`${p.rotulo}${p.parcial ? " (parcial)" : ""}: ${moeda(p.venda)} · margem ${pct(p.margemPct, 2)}`}</title>
                <rect
                  x={cx(i) - larg / 2}
                  y={y}
                  width={larg}
                  height={Math.max(0, base - y)}
                  rx="3"
                  fill="currentColor"
                  className={cn(sel ? "text-fct-red" : "text-sky-600/70", p.parcial && "opacity-50")}
                />
                <text x={cx(i)} y={y - 5} textAnchor="middle" fontSize="11" fill="currentColor" className={cn("tabular-nums", sel ? "font-semibold text-foreground" : "text-muted-foreground")}>
                  {curto(p.venda)}
                </text>
                <text x={cx(i)} y={base + 16} textAnchor="middle" fontSize="11" fill="currentColor" className={sel ? "font-semibold text-foreground" : "text-muted-foreground"}>
                  {p.rotulo}
                </text>
              </g>
            );
          })}
          {linha && <path d={linha} fill="none" stroke="currentColor" className="text-amber-600" strokeWidth="2" strokeLinejoin="round" />}
          {pontos.map((p, i) =>
            p.margemPct === null ? null : (
              <g key={`m-${p.mes}`}>
                <circle cx={cx(i)} cy={yM(p.margemPct)} r="3.5" fill="currentColor" className="text-amber-600" />
                <text x={cx(i)} y={yM(p.margemPct) - 8} textAnchor="middle" fontSize="10" fill="currentColor" className="text-amber-700 tabular-nums">
                  {decimal(p.margemPct, 1)}
                </text>
              </g>
            ),
          )}
        </svg>
      </div>
    </div>
  );
}
