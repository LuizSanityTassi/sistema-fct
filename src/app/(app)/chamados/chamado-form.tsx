"use client";

import Link from "next/link";
import * as React from "react";
import { useActionState } from "react";
import { Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { enviarSemLimpar } from "@/components/form/enviar-sem-limpar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DICA_ANEXOS } from "@/lib/chamados/anexos";
import { CATEGORIA_CHAMADO_LABEL, type CategoriaChamado, type PrioridadeChamado } from "@/lib/chamados/rotulos";
import { TIPO_PADRAO_DA_CATEGORIA, TIPOS_CHAMADO, tipoDoValor } from "@/lib/chamados/tipos";
import type { EstadoChamado } from "./actions";
import { BotaoEnviarComAnexos, CampoAnexos } from "./campo-anexos";

type OpcaoUnidade = { id: string; codigo: string; nome: string; grupo: string };

type Props = {
  action: (prev: EstadoChamado, fd: FormData) => Promise<EstadoChamado>;
  unidades: OpcaoUnidade[];
  unidadePadrao: string | null;
  /** Valores pré-preenchidos (ex.: chamado aberto a partir de um ativo de TI). */
  inicial?: { titulo?: string; categoria?: string; tipo?: string };
};

// quem atende cada setor (o mesmo que decide quem vê o chamado)
const QUEM_ATENDE: Record<CategoriaChamado, string> = {
  ti: "a TI atende",
  rh: "o RH atende e só o RH vê o conteúdo",
  financeiro: "o Financeiro atende",
  manutencao: "a equipe de manutenção atende",
  compras: "o setor de compras atende",
  marketing: "o marketing atende",
  outros: "a TI encaminha",
};

// em palavras de quem abre; quem atende pode corrigir depois
const URGENCIAS: { valor: PrioridadeChamado; rotulo: string }[] = [
  { valor: "baixa", rotulo: "Baixa: pode esperar" },
  { valor: "normal", rotulo: "Normal" },
  { valor: "alta", rotulo: "Alta: atrapalha o funcionamento" },
  { valor: "critica", rotulo: "Crítica: parou o trabalho ou há risco para alguém" },
];

export function ChamadoForm({ action, unidades, unidadePadrao, inicial = {} }: Props) {
  const [estado, formAction] = useActionState(action, {});
  const erro = (c: string) => estado.erros?.[c];
  const grupos = new Map<string, OpcaoUnidade[]>();
  for (const u of unidades) grupos.set(u.grupo, [...(grupos.get(u.grupo) ?? []), u]);
  const tipoInicial = tipoDoValor(inicial.tipo)?.valor ?? (inicial.categoria && Object.hasOwn(TIPO_PADRAO_DA_CATEGORIA, inicial.categoria) ? TIPO_PADRAO_DA_CATEGORIA[inicial.categoria as CategoriaChamado] : undefined) ?? "";
  const [tipo, setTipo] = React.useState(tipoInicial);
  const [preparando, setPreparando] = React.useState(false);
  const escolhido = tipoDoValor(tipo);
  // loja obrigatória e urgência são só da manutenção
  const manutencao = escolhido?.categoria === "manutencao";

  return (
    <form action={formAction} onSubmit={enviarSemLimpar(formAction)} noValidate className="space-y-6">
      <ErroFormulario mensagem={estado.erro} />
      <section className="rounded-xl border bg-card p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo id="titulo" label="Título" obrigatorio erro={erro("titulo")} className="sm:col-span-2" dica="Resuma o problema em uma frase">
            <Input id="titulo" name="titulo" defaultValue={inicial.titulo ?? ""} maxLength={120} aria-invalid={!!erro("titulo")} autoFocus />
          </Campo>
          <Campo
            id="tipo"
            label="Tipo do chamado"
            obrigatorio
            erro={erro("tipo")}
            dica={escolhido ? `${escolhido.dica} Vai para ${CATEGORIA_CHAMADO_LABEL[escolhido.categoria]}: ${QUEM_ATENDE[escolhido.categoria]}.` : "Escolha o assunto: ele decide qual setor atende."}
          >
            <SelectNativo id="tipo" name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} aria-invalid={!!erro("tipo")}>
              <option value="" disabled>
                Escolha o tipo…
              </option>
              {TIPOS_CHAMADO.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.rotulo}
                </option>
              ))}
            </SelectNativo>
          </Campo>
          <Campo id="branch_id" label="Unidade" obrigatorio={manutencao} erro={erro("branch_id")} dica={manutencao ? "A loja que precisa do reparo" : undefined}>
            <SelectNativo id="branch_id" name="branch_id" defaultValue={unidadePadrao ?? ""}>
              <option value="">—</option>
              {[...grupos.entries()].map(([grupo, lista]) => (
                <optgroup key={grupo} label={grupo}>
                  {lista.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.codigo} — {u.nome}
                    </option>
                  ))}
                </optgroup>
              ))}
            </SelectNativo>
          </Campo>
          {manutencao && (
            <Campo id="prioridade" label="Urgência" erro={erro("prioridade")}>
              <SelectNativo id="prioridade" name="prioridade" defaultValue="normal">
                {URGENCIAS.map((u) => (
                  <option key={u.valor} value={u.valor}>
                    {u.rotulo}
                  </option>
                ))}
              </SelectNativo>
            </Campo>
          )}
          <Campo id="arquivo" label="Fotos e anexos (opcional)" erro={erro("arquivo")} dica={DICA_ANEXOS}>
            <CampoAnexos id="arquivo" name="arquivo" aria-invalid={!!erro("arquivo")} aoPreparar={setPreparando} />
          </Campo>
          <Campo id="descricao" label="Descrição" erro={erro("descricao")} className="sm:col-span-2" dica="O que aconteceu, desde quando, o que já tentou">
            <textarea
              id="descricao"
              name="descricao"
              rows={5}
              maxLength={4000}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
            />
          </Campo>
        </div>
      </section>
      <div className="flex items-center gap-2">
        <BotaoEnviarComAnexos preparando={preparando} rotuloPendente="Abrindo…">
          Abrir chamado
        </BotaoEnviarComAnexos>
        <Button type="button" variant="ghost" nativeButton={false} render={<Link href="/chamados" />}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
