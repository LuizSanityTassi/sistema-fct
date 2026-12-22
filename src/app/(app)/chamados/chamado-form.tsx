"use client";

import Link from "next/link";
import * as React from "react";
import { useActionState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { CampoArquivo } from "@/components/form/campo-arquivo";
import { Formulario } from "@/components/form/formulario";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DOCUMENTO } from "@/lib/arquivos/regras";
import { CATEGORIA_CHAMADO_LABEL, type CategoriaChamado } from "@/lib/chamados/rotulos";
import { TIPO_PADRAO_DA_CATEGORIA, TIPOS_CHAMADO, tipoDoValor } from "@/lib/chamados/tipos";
import { TIPO_ATIVO_LABEL } from "@/lib/ti/rotulos";
import type { EstadoChamado } from "./actions";

type OpcaoUnidade = { id: string; codigo: string; nome: string; grupo: string };
export type OpcaoEquipamento = { id: string; tipo: string; descricao: string; patrimonio: string | null };

type Props = {
  action: (prev: EstadoChamado, fd: FormData) => Promise<EstadoChamado>;
  unidades: OpcaoUnidade[];
  unidadePadrao: string | null;
  /** Código deste formulário: enviar de novo (queda de internet, por exemplo) não abre outro chamado. */
  pedido?: string;
  /** Valores pré-preenchidos (ex.: chamado aberto a partir de um ativo de TI). */
  inicial?: { titulo?: string; categoria?: string; tipo?: string; equipamento?: string };
  /** Equipamentos da unidade padrão (null = não deu para carregar) e como buscar os de outra. Sem isto, o campo não aparece. */
  equipamentos?: { daUnidade: OpcaoEquipamento[] | null; buscar: (unidade: string) => Promise<OpcaoEquipamento[] | null> };
};

/** Por tipo, em ordem alfabética: a loja procura "a impressora", não o código. */
function porTipo(itens: OpcaoEquipamento[]) {
  const grupos = new Map<string, OpcaoEquipamento[]>();
  for (const e of itens) {
    const rotulo = TIPO_ATIVO_LABEL[e.tipo] ?? e.tipo;
    const grupo = grupos.get(rotulo);
    if (grupo) grupo.push(e);
    else grupos.set(rotulo, [e]);
  }
  const nome = (e: OpcaoEquipamento) => `${e.descricao}${e.patrimonio ? ` (${e.patrimonio})` : ""}`;
  return [...grupos]
    .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
    .map(([rotulo, lista]) => ({ rotulo, opcoes: lista.map((e) => ({ id: e.id, nome: nome(e) })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true })) }));
}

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

export function ChamadoForm({ action, unidades, unidadePadrao, pedido, inicial = {}, equipamentos }: Props) {
  const [estado, formAction] = useActionState(action, {});
  const erro = (c: string) => estado.erros?.[c];
  const grupos = new Map<string, OpcaoUnidade[]>();
  for (const u of unidades) grupos.set(u.grupo, [...(grupos.get(u.grupo) ?? []), u]);
  const tipoInicial = tipoDoValor(inicial.tipo)?.valor ?? (inicial.categoria ? TIPO_PADRAO_DA_CATEGORIA[inicial.categoria as CategoriaChamado] : undefined) ?? "";
  const [tipo, setTipo] = React.useState(tipoInicial);
  const escolhido = tipoDoValor(tipo);

  const [unidade, setUnidade] = React.useState(unidadePadrao ?? "");
  const [equipamento, setEquipamento] = React.useState(inicial.equipamento ?? "");
  const [daUnidade, setDaUnidade] = React.useState(equipamentos ? equipamentos.daUnidade : []);
  const [buscando, buscar] = React.useTransition();
  const ultima = React.useRef(unidade);
  const trocarUnidade = (nova: string) => {
    setUnidade(nova);
    setEquipamento("");
    ultima.current = nova;
    if (!equipamentos) return;
    buscar(async () => {
      const itens = nova ? await equipamentos.buscar(nova).catch(() => null) : [];
      if (ultima.current === nova) setDaUnidade(itens);
    });
  };
  // equipamento é assunto da TI; quem veio da ficha dele continua com ele em outro assunto, menos no do RH
  const pedeEquipamento = escolhido?.categoria === "ti" || (!!equipamento && escolhido?.categoria !== "rh");
  const semLista = !buscando && !daUnidade;

  return (
    <Formulario estado={estado} action={formAction} noValidate className="space-y-6">
      {pedido && <input type="hidden" name="pedido" value={pedido} />}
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
          <Campo id="branch_id" label="Unidade" erro={erro("branch_id")}>
            <SelectNativo id="branch_id" name="branch_id" value={unidade} onChange={(e) => trocarUnidade(e.target.value)}>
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
          {pedeEquipamento && (buscando || !daUnidade || daUnidade.length > 0) && (
            <Campo
              id="equipamento"
              label="Equipamento (opcional)"
              erro={erro("equipamento")}
              dica={semLista ? "Não consegui carregar os equipamentos desta unidade. Pode abrir o chamado assim mesmo e dizer qual é na descrição." : "O código está na etiqueta colada nele. Se não souber qual é, deixe em branco."}
            >
              <SelectNativo id="equipamento" name="equipamento" value={equipamento} onChange={(e) => setEquipamento(e.target.value)} disabled={buscando || semLista}>
                <option value="">{buscando ? "Carregando…" : "Nenhum ou não sei"}</option>
                {!buscando &&
                  porTipo(daUnidade ?? []).map((g) => (
                    <optgroup key={g.rotulo} label={g.rotulo}>
                      {g.opcoes.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.nome}
                        </option>
                      ))}
                    </optgroup>
                  ))}
              </SelectNativo>
            </Campo>
          )}
          <Campo id="arquivo" label="Anexo (opcional)" erro={erro("arquivo")}>
            <CampoArquivo id="arquivo" name="arquivo" regra={DOCUMENTO} aria-invalid={!!erro("arquivo")} />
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
        <BotaoSalvar rotuloPendente="Abrindo…">Abrir chamado</BotaoSalvar>
        <Button type="button" variant="ghost" nativeButton={false} render={<Link href="/chamados" />}>
          Cancelar
        </Button>
      </div>
    </Formulario>
  );
}
