import type { ReactNode } from "react";
import type { DiarioEmpresa } from "@/lib/data/caixa";
import { formatarData, formatarMoeda } from "@/lib/formatos";
import { saldosDaEmpresa } from "@/lib/fluxo-caixa/saldos";
import { salvarFluxoDiario } from "../caixa/actions";
import { CelulaEditavel } from "../caixa-contabil/celula-editavel";
import { salvarPrevisaoCelula } from "./actions";

const RECEBIDO = [
  ["receber_dinheiro", "Dinheiro (depósito)"],
  ["receber_pix", "PIX"],
  ["receber_boletos", "Boletos"],
] as const;
/** Cores da faixa de cada empresa (como na planilha: VARELA vermelho, NAZÁRIO azul-escuro). */
const FAIXA: Record<string, { topo: string; bloco: string; total: string }> = {
  VARELA: { topo: "bg-red-800", bloco: "bg-red-700", total: "bg-red-50" },
  NAZÁRIO: { topo: "bg-sky-900", bloco: "bg-sky-800", total: "bg-sky-50" },
};
const tom = (v: number) => (v < 0 ? "text-red-700" : "text-emerald-700");

type Props = {
  data: string;
  empresa: string;
  /** do fluxo: previsão do financeiro, a pagar do Omie (e onde ele se divide) e motivo do dia */
  fluxo: { receber: number | null; cartao: number | null; pagar: number; motivo: string | null; lugares: [string, number][] };
  /** da tela Caixa (os mesmos números): conferência, o que entrou e saldos das contas */
  caixa: DiarioEmpresa | undefined;
  podeEditar: boolean;
  /** conferência, recebido e saldos: só Administrador e Financeiro (como na tela Caixa) */
  podeCaixa: boolean;
  /** a empresa nunca teve o a pagar do Omie importado (o 0,00 não é “nada a pagar”) */
  semPagarImportado?: boolean;
};

/** Bloco com faixa de título colorida e tabela de linhas (as linhas editáveis são <tr> com <CelulaEditavel>). */
function Bloco({ titulo, faixa, children }: { titulo: string; faixa: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border">
      <h3 className={`px-3 py-1.5 text-xs font-bold tracking-wide text-white uppercase ${faixa}`}>{titulo}</h3>
      <table className="w-full text-sm">
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Cartão de resumo (rótulo colorido, número grande, legenda). */
function Cartao({ rotulo, faixa, legenda, children }: { rotulo: string; faixa: string; legenda?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border">
      <p className={`px-2 py-1 text-center text-[11px] font-bold tracking-wide text-white uppercase ${faixa}`}>{rotulo}</p>
      <div className="flex min-h-12 items-center justify-center bg-muted/40 px-1 py-2 text-center">{children}</div>
      <p className="border-t bg-amber-50/70 px-2 py-0.5 text-center text-[10px] text-muted-foreground italic">{legenda ?? " "}</p>
    </div>
  );
}

/** Foto do dia de uma empresa, em blocos: resumo, a receber, saldo por conta e cartão. */
export function CartaoDia({ data, empresa, fluxo, caixa, podeEditar, podeCaixa, semPagarImportado }: Props) {
  const f = FAIXA[empresa] ?? FAIXA.VARELA;
  const g = (c: string) => caixa?.campos[c] ?? null;
  const receber = fluxo.receber ?? 0;
  const balanco = receber - fluxo.pagar;
  const recebido = RECEBIDO.reduce((t, [c]) => t + (g(c) ?? 0), 0);
  const contas = saldosDaEmpresa(empresa);
  const saldos = contas.reduce((t, [c]) => t + (g(c) ?? 0), 0);
  const prev = { empresa, data };
  const cx = { grupo: empresa, data };
  const moedaCel = (v: number | null) => (v == null ? "—" : formatarMoeda(v));

  return (
    <section className="min-w-0 space-y-3">
      <h2 className={`rounded-lg px-3 py-2 text-sm font-bold tracking-wide text-white uppercase ${f.topo}`}>{empresa}</h2>

      {/* resumo do dia */}
      <div className="grid grid-cols-3 gap-2">
        <Cartao rotulo="A receber" faixa={f.bloco} legenda="Previsão do dia">
          <table>
            <tbody>
              <tr>
                <CelulaEditavel rotulo={`Previsão a receber do dia, ${empresa}`} action={salvarPrevisaoCelula} campos={{ ...prev, campo: "receber" }} valorAtual={fluxo.receber} exibicao={formatarMoeda(receber)} classe="whitespace-nowrap text-sm font-bold text-emerald-700 xl:text-base" podeEditar={podeEditar} />
              </tr>
            </tbody>
          </table>
        </Cartao>
        <Cartao rotulo="Total a pagar" faixa={f.bloco} legenda={semPagarImportado ? "⚠ Omie ainda não importado" : "Contas a pagar do Omie"}>
          <span className="whitespace-nowrap text-sm font-bold tabular-nums text-red-700 xl:text-base">{formatarMoeda(fluxo.pagar)}</span>
        </Cartao>
        <Cartao rotulo="Balanço" faixa={f.bloco} legenda="A receber − a pagar">
          <span className={`whitespace-nowrap text-sm font-bold tabular-nums xl:text-base ${tom(balanco)}`}>{formatarMoeda(balanco)}</span>
        </Cartao>
      </div>

      {/* o que entrou */}
      <Bloco titulo={`A receber do dia — ${empresa}`} faixa={f.bloco}>
        {RECEBIDO.map(([c, r]) => (
          <tr key={c} className="border-b">
            <td className="px-3 py-1">{r}</td>
            <CelulaEditavel rotulo={`${r}, ${empresa}`} action={salvarFluxoDiario} campos={{ ...cx, campo: c }} valorAtual={g(c)} exibicao={moedaCel(g(c))} podeEditar={podeCaixa} />
          </tr>
        ))}
        <tr className={`font-semibold ${f.total}`}>
          <td className="px-3 py-1 text-xs uppercase">Total</td>
          <td className="px-3 py-1 text-right tabular-nums text-emerald-700">{formatarMoeda(recebido)}</td>
        </tr>
      </Bloco>

      {/* saldos das contas */}
      <Bloco titulo={`Saldo por conta — ${empresa}`} faixa={f.bloco}>
        {contas.map(([c, r]) => (
          <tr key={c} className="border-b">
            <td className="px-3 py-1">{r}</td>
            <CelulaEditavel rotulo={`${r}, ${empresa}`} action={salvarFluxoDiario} campos={{ ...cx, campo: c }} valorAtual={g(c)} exibicao={moedaCel(g(c))} classe={(g(c) ?? 0) < 0 ? "text-red-700" : ""} podeEditar={podeCaixa} />
          </tr>
        ))}
        <tr className={`font-semibold ${f.total}`}>
          <td className="px-3 py-1 text-xs uppercase">Total em conta</td>
          <td className={`px-3 py-1 text-right tabular-nums ${saldos < 0 ? "text-red-700" : ""}`}>{formatarMoeda(saldos)}</td>
        </tr>
        <tr className="border-t text-xs text-muted-foreground">
          <td className="px-3 py-1">Balanço + saldo das contas</td>
          <td className={`px-3 py-1 text-right tabular-nums ${tom(balanco + saldos)}`}>{formatarMoeda(balanco + saldos)}</td>
        </tr>
      </Bloco>

      {/* cartão */}
      <Bloco titulo="Agenda financeira — cartões" faixa="bg-amber-500">
        <tr>
          <td className="px-3 py-1.5">Previsão de cartão (dia)</td>
          <CelulaEditavel rotulo={`Previsão de cartão do dia, ${empresa}`} action={salvarPrevisaoCelula} campos={{ ...prev, campo: "cartao" }} valorAtual={fluxo.cartao} exibicao={moedaCel(fluxo.cartao)} classe="font-semibold text-amber-700" podeEditar={podeEditar} />
        </tr>
      </Bloco>

      {caixa && (
        <p className="text-xs text-muted-foreground">
          Lançado no sistema em {formatarData(data)}: pago {formatarMoeda(caixa.pagoAuto)} · recebido {formatarMoeda(caixa.recebidoLancado)}.
        </p>
      )}
    </section>
  );
}
