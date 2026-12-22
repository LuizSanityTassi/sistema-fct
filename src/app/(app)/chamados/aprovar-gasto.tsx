"use client";

import * as React from "react";
import { useActionState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { ErroFormulario } from "@/components/form/campo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SECAO_GASTO_LABEL, type SecaoGasto } from "@/lib/chamados/gastos";
import { formatarMoeda } from "@/lib/formatos";
import type { EstadoChamado } from "./actions";

type Acao = (prev: EstadoChamado, fd: FormData) => Promise<EstadoChamado>;
type GastoVisto = { id: string; ticketId: string; secao: SecaoGasto; valor: number; dataGasto: string; descricao: string | null; aprovado: boolean };

/** Conteúdo do diálogo: só existe enquanto ele está aberto, então abre sempre sem erro antigo. */
function FormAprovar({ gasto, action, fechar }: { gasto: GastoVisto; action: Acao; fechar: () => void }) {
  const [estado, formAction] = useActionState(async (prev: EstadoChamado, fd: FormData) => {
    const resultado = await action(prev, fd);
    if (resultado.ok) fechar();
    return resultado;
  }, {});
  // o servidor só aprova o gasto que estava na tela: se ele mudou, a pessoa confere o valor novo e confirma de novo
  const campos = {
    id: gasto.id,
    ticket_id: gasto.ticketId,
    valor: String(gasto.valor),
    secao: gasto.secao,
    data_gasto: gasto.dataGasto,
    descricao: gasto.descricao ?? "",
    desfazer: gasto.aprovado ? "1" : "0",
  };
  return (
    <form action={formAction} className="space-y-4">
      <ErroFormulario mensagem={estado.erro} />
      {Object.entries(campos).map(([nome, valor]) => (
        <input key={nome} type="hidden" name={nome} value={valor} />
      ))}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Voltar</DialogClose>
        <BotaoSalvar rotuloPendente="Aguarde…">{gasto.aprovado ? "Desfazer" : "Aprovar"}</BotaoSalvar>
      </DialogFooter>
    </form>
  );
}

/** Botão de aprovar (ou desfazer a aprovação de) um gasto, com confirmação. Se não der certo, o motivo aparece no diálogo. */
export function AprovarGasto({ gasto, numero, action }: { gasto: GastoVisto; numero?: number | null; action: Acao }) {
  const [aberto, setAberto] = React.useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setAberto(true)}>
        {gasto.aprovado ? "Desfazer aprovação" : "Aprovar"}
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{gasto.aprovado ? "Desfazer a aprovação deste gasto?" : "Aprovar este gasto?"}</DialogTitle>
            <DialogDescription>
              {SECAO_GASTO_LABEL[gasto.secao] ?? gasto.secao}: {formatarMoeda(gasto.valor)}
              {numero ? ` (chamado #${numero})` : ""}.{gasto.aprovado ? "" : " Se o gasto for editado depois, a aprovação cai."}
            </DialogDescription>
          </DialogHeader>
          <FormAprovar gasto={gasto} action={action} fechar={() => setAberto(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
