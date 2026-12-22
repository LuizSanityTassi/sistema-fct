"use client";

import * as React from "react";
import { useActionState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { AvisoSucesso, Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { AVISO_APROVACAO_RETIRADA, SECOES_GASTO, type SecaoGasto } from "@/lib/chamados/gastos";
import type { EstadoChamado } from "./actions";

type Acao = (prev: EstadoChamado, fd: FormData) => Promise<EstadoChamado>;

export type GastoEditavel = { id: string; secao: SecaoGasto; valor: number; descricao: string | null; dataGasto: string };

/** Botão "Editar" que abre o diálogo com os dados do gasto. */
export function EditarGasto({ gasto, action }: { gasto: GastoEditavel; action: Acao }) {
  const [aberto, setAberto] = React.useState(false);
  // fecha o diálogo quando salva (direto no envio, sem efeito)
  // se a edição derrubou a aprovação, o diálogo fica aberto com o aviso para a pessoa ler
  const [aviso, setAviso] = React.useState<string | undefined>();
  const [estado, formAction] = useActionState(async (prev: EstadoChamado, fd: FormData) => {
    const resultado = await action(prev, fd);
    if (resultado.ok) {
      if (resultado.ok.includes(AVISO_APROVACAO_RETIRADA)) setAviso(resultado.ok);
      else setAberto(false);
    }
    return resultado;
  }, {});
  const id = `gasto-${gasto.id}`;
  // campos controlados: o React 19 zera campos soltos depois de a ação terminar, mesmo com erro, e a pessoa perderia o que digitou
  const [secao, setSecao] = React.useState<string>(gasto.secao);
  const [valor, setValor] = React.useState(gasto.valor.toFixed(2).replace(".", ","));
  const [data, setData] = React.useState(gasto.dataGasto);
  const [descricao, setDescricao] = React.useState(gasto.descricao ?? "");
  function abrir() {
    setSecao(gasto.secao);
    setValor(gasto.valor.toFixed(2).replace(".", ","));
    setData(gasto.dataGasto);
    setDescricao(gasto.descricao ?? "");
    setAviso(undefined);
    setAberto(true);
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={abrir}>
        Editar
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar gasto</DialogTitle>
            <DialogDescription>Mude a seção, o valor, a data ou a descrição. A alteração fica registrada na auditoria.</DialogDescription>
          </DialogHeader>
          <Formulario estado={estado} action={formAction} noValidate className="space-y-4">
            <ErroFormulario mensagem={estado.erro} />
            <AvisoSucesso mensagem={aviso} />
            <div className="grid gap-3 sm:grid-cols-3">
              <Campo id={`${id}-secao`} label="Seção" obrigatorio erro={estado.erros?.secao}>
                <SelectNativo id={`${id}-secao`} name="secao" value={secao} onChange={(e) => setSecao(e.target.value)}>
                  {SECOES_GASTO.map((s) => (
                    <option key={s.valor} value={s.valor}>
                      {s.rotulo}
                    </option>
                  ))}
                </SelectNativo>
              </Campo>
              <Campo id={`${id}-valor`} label="Valor (R$)" obrigatorio erro={estado.erros?.valor}>
                <Input id={`${id}-valor`} name="valor" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
              </Campo>
              <Campo id={`${id}-data`} label="Data" obrigatorio erro={estado.erros?.data_gasto}>
                <Input id={`${id}-data`} name="data_gasto" type="date" value={data} onChange={(e) => setData(e.target.value)} />
              </Campo>
            </div>
            <Campo id={`${id}-descricao`} label="Descrição (opcional)" erro={estado.erros?.descricao}>
              <Input id={`${id}-descricao`} name="descricao" maxLength={300} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
            </Campo>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>Voltar</DialogClose>
              <BotaoSalvar rotuloPendente="Salvando…">Salvar</BotaoSalvar>
            </DialogFooter>
          </Formulario>
        </DialogContent>
      </Dialog>
    </>
  );
}
