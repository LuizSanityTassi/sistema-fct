"use client";

import Link from "next/link";
import { useActionState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { CampoArquivo } from "@/components/form/campo-arquivo";
import { Formulario } from "@/components/form/formulario";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DOCUMENTO } from "@/lib/arquivos/regras";
import { ANDAMENTOS, ROTULO_ANDAMENTO } from "@/lib/filiais/documentos";
import { salvarDocumentoFilial } from "../../../documentos-actions";

type Props = {
  branchId: string;
  tipo: string;
  valores: { andamento: string; numero: string | null; emissao: string | null; vencimento: string | null; observacao: string | null };
  anexo: { id: string; nome: string } | null;
  voltarPara: string;
};

export function DocumentoForm({ branchId, tipo, valores, anexo, voltarPara }: Props) {
  const [estado, action] = useActionState(salvarDocumentoFilial, {});
  const erro = (c: string) => estado.erros?.[c];

  return (
    <Formulario estado={estado} action={action} noValidate className="space-y-6">
      <input type="hidden" name="branch_id" value={branchId} />
      <input type="hidden" name="tipo" value={tipo} />
      <ErroFormulario mensagem={estado.erro} />

      <section className="rounded-xl border bg-card p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo id="andamento" label="Situação" obrigatorio erro={erro("andamento")}>
            <SelectNativo id="andamento" name="andamento" defaultValue={valores.andamento}>
              {ANDAMENTOS.map((a) => (
                <option key={a} value={a}>
                  {ROTULO_ANDAMENTO[a]}
                </option>
              ))}
            </SelectNativo>
          </Campo>
          <Campo id="numero" label="Número / protocolo" erro={erro("numero")}>
            <Input id="numero" name="numero" defaultValue={valores.numero ?? ""} maxLength={60} />
          </Campo>
          <Campo id="emissao" label="Emissão" erro={erro("emissao")}>
            <Input id="emissao" name="emissao" type="date" defaultValue={valores.emissao ?? ""} />
          </Campo>
          <Campo id="vencimento" label="Vencimento" erro={erro("vencimento")} dica="Sem data, o sistema não avisa o vencimento.">
            <Input id="vencimento" name="vencimento" type="date" defaultValue={valores.vencimento ?? ""} />
          </Campo>
          <Campo id="observacao" label="Observação" erro={erro("observacao")} className="sm:col-span-2">
            <Input id="observacao" name="observacao" defaultValue={valores.observacao ?? ""} maxLength={500} placeholder="Ex.: falta habite-se, encaminhado para a contabilidade…" />
          </Campo>
          <Campo id="anexo" label={anexo ? "Trocar o arquivo" : "Arquivo do documento"} erro={erro("anexo")} className="sm:col-span-2">
            <CampoArquivo id="anexo" name="anexo" regra={DOCUMENTO} />
          </Campo>
          {anexo && (
            <div className="flex flex-wrap items-center gap-3 text-sm sm:col-span-2">
              <a href={`/api/arquivos/alvara/${anexo.id}`} className="text-fct-tinta underline">
                {anexo.nome}
              </a>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input type="checkbox" name="remover_anexo" value="1" /> remover o arquivo
              </label>
            </div>
          )}
        </div>
      </section>

      <div className="flex justify-end gap-2">
        <Button variant="outline" nativeButton={false} render={<Link href={voltarPara} />}>
          Cancelar
        </Button>
        <BotaoSalvar />
      </div>
    </Formulario>
  );
}
