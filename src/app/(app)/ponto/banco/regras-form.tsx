"use client";

import { useActionState, useState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { AvisoSucesso, Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Input } from "@/components/ui/input";
import { ACORDO_LABEL, PRAZO_MAXIMO, type RegrasBanco } from "@/lib/ponto/banco-regras";
import { duracao } from "@/lib/ponto/calculo";
import type { EstadoPonto } from "@/lib/ponto/form";

type Props = { action: (prev: EstadoPonto, fd: FormData) => Promise<EstadoPonto>; regras: RegrasBanco };

export function RegrasBancoForm({ action, regras }: Props) {
  const [estado, formAction] = useActionState(action, {});
  const [tipo, setTipo] = useState<"individual" | "coletivo">(regras.tipoAcordo);
  const erro = (c: string) => estado.erros?.[c];
  return (
    <Formulario estado={estado} action={formAction} noValidate className="space-y-3 border-t px-5 py-4">
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Campo id="rg-tipo" label="Tipo de acordo" obrigatorio>
          <SelectNativo id="rg-tipo" name="tipo_acordo" value={tipo} onChange={(e) => setTipo(e.target.value === "coletivo" ? "coletivo" : "individual")}>
            <option value="individual">{ACORDO_LABEL.individual}</option>
            <option value="coletivo">{ACORDO_LABEL.coletivo}</option>
          </SelectNativo>
        </Campo>
        <Campo id="rg-prazo" label="Prazo para compensar (meses)" obrigatorio erro={erro("prazo_meses")} dica={`Máximo ${PRAZO_MAXIMO[tipo]} meses neste tipo de acordo.`}>
          <Input id="rg-prazo" name="prazo_meses" type="number" min={1} max={PRAZO_MAXIMO[tipo]} defaultValue={regras.prazoMeses} aria-invalid={!!erro("prazo_meses")} />
        </Campo>
        <Campo id="rg-adic" label="Adicional ao pagar horas vencidas (%)" obrigatorio erro={erro("adicional_pct")} dica="CLT: no mínimo 50%. Confira a convenção do sindicato.">
          <Input id="rg-adic" name="adicional_pct" inputMode="decimal" defaultValue={String(regras.adicionalPct).replace(".", ",")} aria-invalid={!!erro("adicional_pct")} />
        </Campo>
        <Campo id="rg-pos" label="Limite de saldo positivo" erro={erro("limite_positivo")} dica="Acima disso o portal avisa para programar folgas. 0 = sem limite.">
          <Input id="rg-pos" name="limite_positivo" inputMode="decimal" defaultValue={duracao(regras.limitePositivoMin)} aria-invalid={!!erro("limite_positivo")} />
        </Campo>
        <Campo id="rg-neg" label="Limite de saldo negativo" erro={erro("limite_negativo")} dica="Horas que o funcionário pode ficar devendo. 0 = sem limite.">
          <Input id="rg-neg" name="limite_negativo" inputMode="decimal" defaultValue={duracao(regras.limiteNegativoMin)} aria-invalid={!!erro("limite_negativo")} />
        </Campo>
        <Campo id="rg-vig" label="Banco implantado em" erro={erro("vigente_desde")} dica="Horas de antes desta data ganham o prazo inteiro a partir dela.">
          <Input id="rg-vig" name="vigente_desde" type="date" defaultValue={regras.vigenteDesde ?? ""} aria-invalid={!!erro("vigente_desde")} />
        </Campo>
        <Campo id="rg-obs" label="Observação" erro={erro("observacao")} className="sm:col-span-2 lg:col-span-3">
          <Input id="rg-obs" name="observacao" maxLength={500} defaultValue={regras.observacao ?? ""} placeholder="Ex.: conforme convenção coletiva 2026/2027, cláusula 30" />
        </Campo>
      </div>
      <BotaoSalvar>Salvar regras</BotaoSalvar>
    </Formulario>
  );
}

export function AcordoBancoForm({ action, hoje, atual }: { action: (prev: EstadoPonto, fd: FormData) => Promise<EstadoPonto>; hoje: string; atual: { tipo: string; assinado_em: string; observacao: string | null } | null }) {
  const [estado, formAction] = useActionState(action, {});
  const erro = (c: string) => estado.erros?.[c];
  return (
    <Formulario estado={estado} action={formAction} noValidate className="space-y-3">
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <Campo id="ac-tipo" label="Tipo">
          <SelectNativo id="ac-tipo" name="tipo" defaultValue={atual?.tipo ?? "individual"}>
            <option value="individual">Individual escrito</option>
            <option value="coletivo">Coletivo (sindicato)</option>
          </SelectNativo>
        </Campo>
        <Campo id="ac-data" label="Assinado em" obrigatorio erro={erro("assinado_em")}>
          <Input id="ac-data" name="assinado_em" type="date" max={hoje} defaultValue={atual?.assinado_em ?? hoje} aria-invalid={!!erro("assinado_em")} />
        </Campo>
        <Campo id="ac-obs" label="Observação" className="sm:col-span-2">
          <Input id="ac-obs" name="observacao" maxLength={300} defaultValue={atual?.observacao ?? ""} placeholder="Ex.: via assinada na pasta do funcionário" />
        </Campo>
      </div>
      <BotaoSalvar>{atual ? "Corrigir acordo" : "Registrar acordo assinado"}</BotaoSalvar>
    </Formulario>
  );
}
