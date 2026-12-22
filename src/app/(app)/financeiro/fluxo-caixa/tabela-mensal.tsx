import { Fragment } from "react";
import { COLUNAS, type Celula, type Cor, type Coluna, type LinhaPronta, type Secao } from "@/lib/fluxo-caixa/mensal";
import { CelulaEditavel } from "../caixa-contabil/celula-editavel";
import { salvarMensalCelula } from "./actions";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const CABECALHO: Record<Coluna | "acertividade", string> = { provisao: "Provisão / Omie", media: "Média dos meses", realizado: "Realizado", acertividade: "Acertividade" };
const decimal = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Cores como na planilha: rótulo cheio e células em tom claro. */
const COR: Record<Cor, { rotulo: string; celula: string }> = {
  azul: { rotulo: "bg-sky-500 text-white", celula: "bg-sky-100" },
  verde: { rotulo: "bg-green-600 text-white", celula: "bg-green-100" },
  vermelho: { rotulo: "bg-red-400 text-neutral-950", celula: "bg-red-100" },
  amarelo: { rotulo: "bg-amber-300 text-neutral-950", celula: "bg-amber-50" },
};
const FAIXA: Record<string, string> = { VARELA: "bg-red-900", NAZÁRIO: "bg-sky-900", "GRUPO INTEIRO": "bg-neutral-700" };

/** Despesa aparece entre parênteses, como na planilha; saldo negativo em vermelho. */
function mostrar(v: number | null, despesa: boolean) {
  if (v == null) return "—";
  return v < 0 || (despesa && v > 0) ? `(${decimal.format(Math.abs(v))})` : decimal.format(v);
}

function Valor({ cel, linha, coluna, empresa, mes, fundo }: { cel: Celula; linha: LinhaPronta; coluna: Coluna; empresa: string; mes: string; fundo: string }) {
  const despesa = linha.def.natureza === "despesa";
  const corTexto = cel.valor != null && cel.valor < 0 ? "text-red-700" : "";
  const exibicao = mostrar(cel.valor, despesa);
  const ajustado = cel.manual != null && cel.auto != null;
  const base = `${coluna === "provisao" ? "border-l-2 border-l-neutral-400" : ""} ${ajustado ? "" : fundo} ${corTexto} ${coluna === "realizado" ? "font-semibold" : ""}`;
  if (!cel.editavel) return <td className={`px-2 py-0.5 text-right tabular-nums ${base}`}>{exibicao}</td>;
  return (
    <CelulaEditavel
      rotulo={`${linha.def.rotulo}, ${CABECALHO[coluna]}, ${MESES[Number(mes.slice(5, 7)) - 1]}, ${empresa}`}
      action={salvarMensalCelula}
      campos={{ empresa, mes, linha: linha.def.chave, coluna }}
      valorAtual={cel.manual}
      exibicao={exibicao}
      automatico={cel.auto == null ? undefined : mostrar(cel.auto, despesa)}
      ajustado={ajustado}
      classe={base}
      podeEditar
    />
  );
}

/**
 * Quadro mensal no formato da planilha do contador: um bloco de 4 colunas por mês e uma seção por empresa (mais o grupo
 * inteiro). Clique no valor para digitar; apague para voltar ao calculado.
 */
export function TabelaMensal({ secoes, ano, mesAtual, tabelaOk }: { secoes: Secao[]; ano: string; mesAtual: number | null; tabelaOk: boolean }) {
  return (
    <div className="space-y-6">
      {!tabelaOk && (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          A tabela dos valores digitados ainda não foi criada no banco (migração 0218): o quadro mostra só o que é calculado e não dá para digitar.
        </p>
      )}
      {secoes.map((sec) => (
        <div key={sec.empresa} className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className={`sticky left-0 z-20 min-w-48 px-3 py-2 text-left text-sm font-bold tracking-wide text-white uppercase ${FAIXA[sec.empresa] ?? "bg-neutral-800"}`} rowSpan={2}>
                  {sec.empresa}
                  <span className="block text-[10px] font-normal normal-case opacity-80">Fluxo de caixa · {ano}</span>
                </th>
                {MESES.map((nome, m) => (
                  <th key={nome} colSpan={4} className={`border-l-2 border-l-neutral-400 px-2 py-1 text-center text-sm font-bold text-neutral-900 ${m === mesAtual ? "bg-amber-400" : "bg-amber-200"}`}>
                    {nome}
                  </th>
                ))}
              </tr>
              <tr className="text-[10px] font-bold text-white uppercase">
                {MESES.flatMap((nome) => [
                  ...COLUNAS.map((c, i) => (
                    <th key={`${nome}-${c}`} className={`min-w-28 px-2 py-1 text-right ${i === 0 ? "border-l-2 border-l-neutral-400" : ""} ${FAIXA[sec.empresa] ?? "bg-neutral-800"}`}>
                      {CABECALHO[c]}
                    </th>
                  )),
                  <th key={`${nome}-acert`} className={`min-w-20 px-2 py-1 text-right ${FAIXA[sec.empresa] ?? "bg-neutral-800"}`}>
                    {CABECALHO.acertividade}
                  </th>,
                ])}
              </tr>
            </thead>
            <tbody>
              {sec.linhas.map((linha) => {
                const cor = COR[linha.def.cor];
                const espaco = linha.def.chave === "saldo" || linha.def.chave === "cg";
                return (
                  <tr key={linha.def.chave} className={espaco ? "[&>*]:border-t-8 [&>*]:border-t-card" : ""}>
                    <th className={`sticky left-0 z-10 px-3 py-1 text-left text-xs font-bold whitespace-nowrap ${cor.rotulo}`}>{linha.def.rotulo}</th>
                    {linha.meses.map((x, m) => {
                      const mes = `${ano}-${String(m + 1).padStart(2, "0")}`;
                      return (
                        <Fragment key={mes}>
                          <Valor cel={x.provisao} linha={linha} coluna="provisao" empresa={sec.empresa} mes={mes} fundo={cor.celula} />
                          <Valor cel={x.media} linha={linha} coluna="media" empresa={sec.empresa} mes={mes} fundo={cor.celula} />
                          <Valor cel={x.realizado} linha={linha} coluna="realizado" empresa={sec.empresa} mes={mes} fundo={cor.celula} />
                          <td className={`px-2 py-0.5 text-right text-[11px] tabular-nums italic ${cor.celula}`}>{x.acertividade == null ? "" : `${decimal.format(x.acertividade * 100)}%`}</td>
                        </Fragment>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        Vermelho (CMV, fixas e variáveis): a previsão é o a pagar do Omie. Verde e amarelo: previsão digitada à mão (recebimento e cartão começam pela previsão do diário). Realizado = a parte contábil (todo o a receber entra em Recebimento).
        Média = média dos meses de out/2026 até o mês anterior (o realizado; enquanto o mês não fecha, a previsão), mais ou menos a acertividade do mês anterior. Acertividade = (realizado − previsão) ÷ previsão. Saldo do mês = recebimentos − despesas. Acumulado soma os saldos; um valor digitado nele vira o ponto de partida dos meses seguintes. Clique num valor para digitar; apague para voltar ao calculado (célula amarela = valor digitado no lugar do calculado).
      </p>
    </div>
  );
}
