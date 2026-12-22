"use client";

import * as React from "react";
import { useActionState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { AvisoSucesso, Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { enviarSemLimpar } from "@/components/form/enviar-sem-limpar";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { Input } from "@/components/ui/input";
import { DATA_MINIMA_GASTO, SECAO_GASTO_LABEL, SECOES_GASTO, type SecaoGasto } from "@/lib/chamados/gastos";
import { formatarData, formatarDataHora, formatarMoeda } from "@/lib/formatos";
import type { EstadoChamado } from "./actions";
import { EditarGasto } from "./editar-gasto";

type Gasto = {
  id: string;
  secao: SecaoGasto;
  descricao: string | null;
  valor: number;
  data_gasto: string;
  aprovado_em: string | null;
  aprovadoPor: string | null;
};
type Acao = (prev: EstadoChamado, fd: FormData) => Promise<EstadoChamado>;

/** Gastos do reparo: lista, formulário para somar mais um e o total do chamado. */
export function GastosChamado({
  ticketId,
  gastos,
  hoje,
  cancelado,
  adicionar,
  editar,
  remover,
  podeEditar,
  podeAprovar,
  aprovar,
}: {
  ticketId: string;
  gastos: Gasto[];
  hoje: string;
  /** chamado cancelado: os gastos continuam à vista, mas não somam em nenhum total */
  cancelado: boolean;
  adicionar: Acao;
  editar: (gastoId: string, prev: EstadoChamado, fd: FormData) => Promise<EstadoChamado>;
  remover: (fd: FormData) => Promise<void>;
  /** coordenador de vendas só lança gasto: o botão de editar fica para manutenção, admin e Equipe de manutenção */
  podeEditar: boolean;
  /** só o subcargo Equipe de manutenção vê os botões de aprovar e de excluir */
  podeAprovar: boolean;
  aprovar: (fd: FormData) => Promise<void>;
}) {
  const [estado, formAction] = useActionState(adicionar, {});
  const ref = React.useRef<HTMLFormElement>(null);
  React.useEffect(() => {
    if (estado.ok) ref.current?.reset();
  }, [estado]);

  // só soma o aprovado de chamado não cancelado (mesma regra do painel e da tela de gastos)
  const somam = cancelado ? [] : gastos.filter((g) => g.aprovado_em);
  const somar = (lista: Gasto[]) => lista.reduce((s, g) => s + g.valor, 0);
  const total = somar(somam);
  const aguardando = cancelado ? 0 : somar(gastos.filter((g) => !g.aprovado_em));
  const porSecao = SECOES_GASTO.map((s) => ({ ...s, total: somam.filter((g) => g.secao === s.valor).reduce((a, g) => a + g.valor, 0) })).filter((s) => s.total > 0);

  return (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="mb-4 text-sm font-semibold">Gastos do reparo</h2>

      {gastos.length === 0 ? (
        <p className="mb-4 text-sm text-muted-foreground">Nenhum gasto lançado.</p>
      ) : (
        <ul className="mb-4 divide-y rounded-lg border">
          {gastos.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="font-medium">{SECAO_GASTO_LABEL[g.secao] ?? g.secao}</p>
                <p className="text-xs break-words text-muted-foreground">
                  {formatarData(g.data_gasto)}
                  {g.descricao ? ` · ${g.descricao}` : ""}
                </p>
                <p className={`text-xs ${g.aprovado_em ? "text-emerald-700" : "text-amber-700"}`}>
                  {g.aprovado_em
                    ? `Aprovado${g.aprovadoPor ? ` por ${g.aprovadoPor}` : ""} em ${formatarDataHora(g.aprovado_em)}`
                    : "Aguardando aprovação (não soma)"}
                </p>
              </div>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                <span className="tabular-nums">{formatarMoeda(g.valor)}</span>
                {podeAprovar && (
                  <ConfirmarAcao
                    titulo={g.aprovado_em ? "Desfazer a aprovação deste gasto?" : "Aprovar este gasto?"}
                    descricao={`${SECAO_GASTO_LABEL[g.secao] ?? g.secao}: ${formatarMoeda(g.valor)}.${g.aprovado_em ? "" : " Se o gasto for editado depois, a aprovação cai."}`}
                    rotuloBotao={g.aprovado_em ? "Desfazer aprovação" : "Aprovar"}
                    rotuloConfirmar={g.aprovado_em ? "Desfazer" : "Aprovar"}
                    action={aprovar}
                    campos={{ id: g.id, ticket_id: ticketId, desfazer: g.aprovado_em ? "1" : "0",
                      valor: String(g.valor),
                      secao: g.secao,
                      data_gasto: g.data_gasto,
                      descricao: g.descricao ?? "",
                    }}
                  />
                )}
                {podeEditar && (
                  <EditarGasto
                    gasto={{ id: g.id, secao: g.secao, valor: g.valor, descricao: g.descricao, dataGasto: g.data_gasto }}
                    action={editar.bind(null, g.id)}
                  />
                )}
                {podeAprovar && (
                  <ConfirmarAcao
                    titulo="Excluir este gasto?"
                    descricao={`${SECAO_GASTO_LABEL[g.secao] ?? g.secao}: ${formatarMoeda(g.valor)}. Não dá para desfazer.`}
                    rotuloBotao="Excluir"
                    rotuloConfirmar="Excluir"
                    variant="destructive"
                    action={remover}
                    campos={{ id: g.id, ticket_id: ticketId }}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <form ref={ref} action={formAction} onSubmit={enviarSemLimpar(formAction)} noValidate className="space-y-3 rounded-lg border bg-muted/30 p-3">
        <ErroFormulario mensagem={estado.erro} />
        <AvisoSucesso mensagem={estado.ok} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo id="gasto-secao" label="Seção" obrigatorio erro={estado.erros?.secao}>
            <SelectNativo id="gasto-secao" name="secao" defaultValue="" aria-invalid={!!estado.erros?.secao}>
              <option value="" disabled>
                Escolher…
              </option>
              {SECOES_GASTO.map((s) => (
                <option key={s.valor} value={s.valor}>
                  {s.rotulo}
                </option>
              ))}
            </SelectNativo>
          </Campo>
          <Campo id="gasto-valor" label="Valor (R$)" obrigatorio erro={estado.erros?.valor}>
            <Input id="gasto-valor" name="valor" inputMode="decimal" placeholder="0,00" aria-invalid={!!estado.erros?.valor} />
          </Campo>
          <Campo id="gasto-data" label="Data" obrigatorio erro={estado.erros?.data_gasto}>
            <Input id="gasto-data" name="data_gasto" type="date" defaultValue={hoje} min={DATA_MINIMA_GASTO} max={hoje} aria-invalid={!!estado.erros?.data_gasto} />
          </Campo>
        </div>
        <Campo id="gasto-descricao" label="Descrição (opcional)" erro={estado.erros?.descricao}>
          <Input id="gasto-descricao" name="descricao" maxLength={300} placeholder="Ex.: compressor novo, mão de obra do eletricista" />
        </Campo>
        <div className="flex justify-end">
          <BotaoSalvar rotuloPendente="Salvando…">Adicionar gasto</BotaoSalvar>
        </div>
      </form>

      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 border-t pt-3">
        <div className="text-xs text-muted-foreground">
          {cancelado && gastos.length > 0 && <p>Chamado cancelado: os gastos dele não somam.</p>}
          {aguardando > 0 && <p className="text-amber-700">Aguardando aprovação: {formatarMoeda(aguardando)} (não soma)</p>}
          {porSecao.map((s) => (
            <p key={s.valor}>
              {s.rotulo}: {formatarMoeda(s.total)}
            </p>
          ))}
        </div>
        <p className="text-sm">
          <span className="text-muted-foreground">Total aprovado: </span>
          <strong className="numero">{formatarMoeda(total)}</strong>
        </p>
      </div>
    </section>
  );
}
