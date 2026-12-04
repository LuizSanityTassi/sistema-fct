"use client";

import * as React from "react";
import { useActionState } from "react";
import { Check, Plus, Trash2, X } from "lucide-react";
import { AvisoAtencao, AvisoSucesso, Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DIAS_SEMANA, type AcaoAgenda } from "@/lib/compras/agenda";
import { apagarLancamento, lancarNaAgenda, salvarAgenda, type EstadoAgenda } from "./actions";

type OpcaoFabricante = { fabricante: string; produtos: number; lojas: number; comprador: string; agenda: string | null };
type ValoresAgenda = {
  id?: string;
  nome: string;
  fabricantes: string[];
  dias_semana: number[];
  a_cada_semanas: number;
  entrega_dias: number;
  seguranca_dias: number;
  pedido_minimo: number;
  comprador: string;
  observacao: string;
  ativo: boolean;
  inicio: string;
};

const enviarSemLimpar = (enviar: (fd: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const fd = new FormData(e.currentTarget);
  React.startTransition(() => enviar(fd));
};

/** Cria ou altera uma agenda. Os fabricantes vêm da foto do Click (o nome tem que ser igual ao do Click). */
export function FormAgenda({ valores, opcoes }: { valores: ValoresAgenda; opcoes: OpcaoFabricante[] }) {
  const [estado, enviar, pendente] = useActionState<EstadoAgenda, FormData>(salvarAgenda, {});
  const [fabs, setFabs] = React.useState<string[]>(valores.fabricantes);
  const [busca, setBusca] = React.useState("");
  const [nome, setNome] = React.useState(valores.nome);
  const [comprador, setComprador] = React.useState(valores.comprador);
  const porNome = React.useMemo(() => new Map(opcoes.map((o) => [o.fabricante, o])), [opcoes]);
  const e = estado.erros ?? {};

  const sugestoes = React.useMemo(() => {
    const t = busca.trim().toUpperCase();
    if (t.length < 2) return [];
    return opcoes.filter((o) => !fabs.includes(o.fabricante) && o.fabricante.toUpperCase().includes(t)).slice(0, 12);
  }, [busca, opcoes, fabs]);

  const adicionar = (f: string) => {
    if (!f || fabs.includes(f)) return;
    setFabs((v) => [...v, f]);
    setBusca("");
    if (!nome.trim()) setNome(f);
    const c = porNome.get(f)?.comprador;
    if (!comprador.trim() && c) setComprador(c);
  };

  return (
    <form onSubmit={enviarSemLimpar(enviar)} className="space-y-5">
      {valores.id && <input type="hidden" name="id" value={valores.id} />}
      {fabs.map((f) => (
        <input key={f} type="hidden" name="fabricantes" value={f} />
      ))}

      <div className="grid gap-4 md:grid-cols-2">
        <Campo id="busca-fab" label="Fabricantes (como estão no Click)" obrigatorio erro={e.fabricantes} dica="Digite parte do nome e clique no fabricante. Uma agenda pode juntar vários (ex.: o mesmo grupo).">
          <Input id="busca-fab" value={busca} onChange={(ev) => setBusca(ev.target.value)} placeholder="ex.: EMS, MEDLEY, CIMED…" autoComplete="off" />
        </Campo>
        <div className="grid content-start gap-1.5">
          <span className="text-sm font-medium">Escolhidos</span>
          <div className="flex min-h-9 flex-wrap gap-1.5 rounded-lg border bg-muted/30 p-1.5">
            {fabs.length === 0 && <span className="px-1 py-0.5 text-xs text-muted-foreground">Nenhum ainda.</span>}
            {fabs.map((f) => {
              const o = porNome.get(f);
              return (
                <span key={f} className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-xs">
                  {f}
                  {o ? <span className="text-muted-foreground">· {o.produtos} prod.</span> : <span className="text-amber-700">· não está na foto do Click</span>}
                  <button type="button" onClick={() => setFabs((v) => v.filter((x) => x !== f))} className="rounded p-0.5 hover:bg-muted" aria-label={`Tirar ${f}`}>
                    <X className="size-3" />
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      </div>
      {sugestoes.length > 0 && (
        <ul className="-mt-3 grid gap-1 rounded-lg border bg-card p-1.5 sm:grid-cols-2" aria-label="Fabricantes encontrados">
          {sugestoes.map((o) => (
            <li key={o.fabricante}>
              <button type="button" onClick={() => adicionar(o.fabricante)} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted">
                <span className="flex items-center gap-1.5">
                  <Plus className="size-3.5 text-muted-foreground" aria-hidden />
                  {o.fabricante}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {o.produtos} prod. · {o.lojas} lojas{o.agenda && o.agenda !== valores.nome ? ` · já em "${o.agenda}"` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {busca.trim().length >= 2 && sugestoes.length === 0 && <p className="-mt-3 text-xs text-muted-foreground">Nenhum fabricante com esse nome na foto do Click.</p>}

      <div className="grid gap-4 md:grid-cols-2">
        <Campo id="nome" label="Nome da agenda" obrigatorio erro={e.nome}>
          <Input id="nome" name="nome" value={nome} onChange={(ev) => setNome(ev.target.value)} maxLength={120} />
        </Campo>
        <Campo id="comprador" label="Comprador" dica="Vem do Click ao escolher o fabricante; pode trocar.">
          <Input id="comprador" name="comprador" value={comprador} onChange={(ev) => setComprador(ev.target.value)} maxLength={80} />
        </Campo>
      </div>

      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">
          Dias de compra<span className="text-destructive"> *</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {DIAS_SEMANA.map((d, i) => (
            <label key={d} className="flex cursor-pointer items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-sm has-checked:border-primary has-checked:bg-primary/5">
              <input type="checkbox" name="dias_semana" value={i} defaultChecked={valores.dias_semana.includes(i)} className="accent-primary" />
              {d}
            </label>
          ))}
        </div>
        {e.dias_semana && <p className="text-xs font-medium text-destructive">{e.dias_semana}</p>}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Campo id="a_cada_semanas" label="De quantas em quantas semanas" erro={e.a_cada_semanas} dica="1 = toda semana; 2 = quinzenal.">
          <Input id="a_cada_semanas" name="a_cada_semanas" type="number" min={1} max={8} defaultValue={valores.a_cada_semanas} />
        </Campo>
        <Campo id="entrega_dias" label="Prazo de entrega (dias)" erro={e.entrega_dias} dica="Do pedido até chegar na loja.">
          <Input id="entrega_dias" name="entrega_dias" type="number" min={0} max={60} defaultValue={valores.entrega_dias} />
        </Campo>
        <Campo id="seguranca_dias" label="Segurança (dias)" erro={e.seguranca_dias} dica="Estoque a mais, para não faltar.">
          <Input id="seguranca_dias" name="seguranca_dias" type="number" min={0} max={60} defaultValue={valores.seguranca_dias} />
        </Campo>
        <Campo id="pedido_minimo" label="Pedido mínimo (R$)" erro={e.pedido_minimo} dica="0 = sem mínimo.">
          <Input id="pedido_minimo" name="pedido_minimo" inputMode="decimal" defaultValue={valores.pedido_minimo ? String(valores.pedido_minimo).replace(".", ",") : ""} placeholder="0,00" />
        </Campo>
        <Campo id="inicio" label="Começa em" erro={e.inicio} dica="Sem nada lançado, a 1ª compra é o 1º dia marcado a partir daqui.">
          <Input id="inicio" name="inicio" type="date" defaultValue={valores.inicio} />
        </Campo>
      </div>

      <div className="grid gap-4 md:grid-cols-[1fr_14rem]">
        <Campo id="observacao" label="Observação">
          <Input id="observacao" name="observacao" defaultValue={valores.observacao} maxLength={500} placeholder="representante, condição, contato…" />
        </Campo>
        {valores.id && (
          <Campo id="ativo" label="Situação">
            <SelectNativo id="ativo" name="ativo" defaultValue={valores.ativo ? "1" : "0"}>
              <option value="1">Ativa</option>
              <option value="0">Parada (sai da agenda)</option>
            </SelectNativo>
          </Campo>
        )}
      </div>

      <ErroFormulario mensagem={estado.erro} />
      <Button type="submit" disabled={pendente}>
        <Check data-icon="inline-start" />
        {pendente ? "Salvando…" : valores.id ? "Salvar alterações" : "Criar agenda"}
      </Button>
    </form>
  );
}

/** Apaga um lançamento errado, depois de confirmar. */
export function BotaoApagarLancamento({ id, descricao }: { id: string; descricao: string }) {
  return (
    <form
      action={apagarLancamento}
      onSubmit={(ev) => {
        if (!window.confirm(`Apagar o lançamento "${descricao}"? A próxima compra é recalculada.`)) ev.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="ghost" size="icon-sm" aria-label={`Apagar ${descricao}`} title="Apagar lançamento">
        <Trash2 />
      </Button>
    </form>
  );
}

/** Lança o que aconteceu na compra: comprei (com o valor), pulei ou adiei (para quando). */
export function LancarNaAgenda({ agendaId, hoje, proxima }: { agendaId: string; hoje: string; proxima: string }) {
  const [estado, enviar, pendente] = useActionState<EstadoAgenda, FormData>(lancarNaAgenda, {});
  const [acao, setAcao] = React.useState<AcaoAgenda>("comprei");
  const form = React.useRef<HTMLFormElement>(null);
  // lançou: limpa valor e observação para o próximo
  React.useEffect(() => {
    if (estado.ok) form.current?.reset();
  }, [estado]);
  const e = estado.erros ?? {};
  const amanha = new Date(Date.parse(`${hoje}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return (
    <form ref={form} onSubmit={enviarSemLimpar(enviar)} className="space-y-3">
      <input type="hidden" name="agenda_id" value={agendaId} />
      <input type="hidden" name="acao" value={acao} />
      <div role="radiogroup" aria-label="O que aconteceu" className="flex flex-wrap gap-2">
        {(
          [
            ["comprei", "Comprei"],
            ["pulei", "Pulei esta compra"],
            ["adiei", "Adiei"],
          ] as const
        ).map(([v, r]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={acao === v}
            onClick={() => setAcao(v)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${acao === v ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40"}`}
          >
            {r}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {acao === "adiei" ? (
          <Campo id="nova_data" label="Para quando" erro={e.nova_data} dica={`Estava para ${proxima.split("-").reverse().join("/")}.`}>
            <Input id="nova_data" name="nova_data" type="date" min={amanha > proxima ? amanha : proxima} className="w-44" />
          </Campo>
        ) : (
          <Campo id="data" label={acao === "comprei" ? "Dia da compra" : "Dia"} erro={e.data}>
            <Input id="data" name="data" type="date" max={hoje} defaultValue={hoje} className="w-44" />
          </Campo>
        )}
        {acao === "comprei" && (
          <Campo id="valor" label="Valor do pedido (R$)" erro={e.valor} dica="Opcional.">
            <Input id="valor" name="valor" inputMode="decimal" placeholder="0,00" className="w-40" />
          </Campo>
        )}
        <Campo id="obs" label="Observação" className="min-w-56 flex-1">
          <Input id="obs" name="observacao" maxLength={300} placeholder={acao === "pulei" ? "por quê?" : acao === "adiei" ? "motivo" : "nº do pedido, distribuidora…"} />
        </Campo>
        <Button type="submit" disabled={pendente}>
          <Check data-icon="inline-start" />
          {pendente ? "Lançando…" : "Lançar"}
        </Button>
      </div>
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      {acao === "pulei" && <AvisoAtencao mensagem="Pular conta como se a compra tivesse sido feita: a próxima passa para o dia marcado seguinte." />}
    </form>
  );
}
