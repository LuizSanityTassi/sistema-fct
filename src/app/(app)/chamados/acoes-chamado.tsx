"use client";

import * as React from "react";
import { useActionState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { AvisoSucesso, Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { enviarSemLimpar } from "@/components/form/enviar-sem-limpar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DICA_ANEXOS } from "@/lib/chamados/anexos";
import { PRIORIDADE_LABEL, STATUS_CHAMADO_LABEL, type PrioridadeChamado, type StatusChamado } from "@/lib/chamados/rotulos";
import { PAPEL_LABEL, type AppRole } from "@/lib/roles";
import type { EstadoChamado } from "./actions";
import { BotaoEnviarComAnexos, CampoAnexos } from "./campo-anexos";

type Acao = (prev: EstadoChamado, fd: FormData) => Promise<EstadoChamado>;

const CLASSE_TEXTO =
  "w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:border-destructive";

/** Caixa de comentário (com anexos opcionais) no fim da linha do tempo. */
export function ComentarioForm({ action }: { action: Acao }) {
  const [estado, formAction] = useActionState(action, {});
  const [preparando, setPreparando] = React.useState(false);
  const ref = React.useRef<HTMLFormElement>(null);
  React.useEffect(() => {
    if (estado.ok) ref.current?.reset();
  }, [estado]);

  return (
    <form ref={ref} action={formAction} onSubmit={enviarSemLimpar(formAction)} noValidate className="space-y-3">
      <ErroFormulario mensagem={estado.erro} />
      <textarea
        name="comentario"
        rows={3}
        maxLength={4000}
        placeholder="Escreva uma atualização…"
        aria-label="Comentário"
        aria-invalid={!!estado.erros?.comentario}
        className={CLASSE_TEXTO}
      />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <CampoAnexos name="arquivo" aria-label="Anexos" className="max-w-xs" aria-invalid={!!estado.erros?.arquivo} aoPreparar={setPreparando} />
          <p className={`mt-1 text-xs ${estado.erros?.arquivo ? "text-destructive" : "text-muted-foreground"}`}>{estado.erros?.arquivo ?? DICA_ANEXOS}</p>
        </div>
        <BotaoEnviarComAnexos preparando={preparando} rotuloPendente="Enviando…">
          Comentar
        </BotaoEnviarComAnexos>
      </div>
    </form>
  );
}

/** Conteúdo do diálogo: só existe enquanto ele está aberto, então o erro da tentativa anterior não reaparece. */
function FormStatus({ action, opcoes, exigeRelato, fechar }: { action: Acao; opcoes: StatusChamado[]; exigeRelato: boolean; fechar: () => void }) {
  const id = React.useId();
  const [nova, setNova] = React.useState<StatusChamado>(opcoes[0]);
  const [estado, formAction] = useActionState(async (prev: EstadoChamado, fd: FormData) => {
    const resultado = await action(prev, fd);
    if (resultado.ok) fechar();
    return resultado;
  }, {});
  const relato = exigeRelato && nova === "resolvido";

  return (
    <form action={formAction} onSubmit={enviarSemLimpar(formAction)} noValidate className="space-y-4">
      <ErroFormulario mensagem={estado.erro} />
      {opcoes.length === 1 ? (
        <input type="hidden" name="status" value={opcoes[0]} />
      ) : (
        <Campo id={`${id}-status`} label="Nova situação" obrigatorio>
          <SelectNativo id={`${id}-status`} name="status" value={nova} onChange={(e) => setNova(e.target.value as StatusChamado)}>
            {opcoes.map((s) => (
              <option key={s} value={s}>
                {STATUS_CHAMADO_LABEL[s]}
              </option>
            ))}
          </SelectNativo>
        </Campo>
      )}
      <Campo
        id={`${id}-comentario`}
        label={relato ? "O que foi feito" : "Comentário (opcional)"}
        obrigatorio={relato}
        erro={estado.erros?.comentario}
        dica={relato ? "Ex.: trocado o compressor, testado e funcionando" : undefined}
      >
        <textarea id={`${id}-comentario`} name="comentario" rows={3} maxLength={4000} className={CLASSE_TEXTO} />
      </Campo>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Voltar</DialogClose>
        <BotaoSalvar rotuloPendente="Salvando…">Confirmar</BotaoSalvar>
      </DialogFooter>
    </form>
  );
}

/** Mudança de situação com comentário. Com uma opção só, o botão já diz o que ela faz (Concluir, Reabrir, Cancelar chamado). */
export function AlterarStatusChamado({
  action,
  statusAtual,
  opcoes,
  exigeRelato = false,
}: {
  action: Acao;
  statusAtual: StatusChamado;
  opcoes: StatusChamado[];
  /** manutenção: para concluir, é preciso contar o que foi feito */
  exigeRelato?: boolean;
}) {
  const [aberto, setAberto] = React.useState(false);
  // confirmada a mudança, a página volta com outras opções: o diálogo aberto continua com as que tinha
  const [doDialogo, setDoDialogo] = React.useState(opcoes);
  if (opcoes.length === 0 && !aberto) return null;
  const mostradas = aberto ? doDialogo : opcoes;
  const unica = mostradas.length === 1 ? mostradas[0] : null;
  const rotulo = unica === "resolvido" ? "Concluir" : unica === "cancelado" ? "Cancelar chamado" : unica === "aberto" ? "Reabrir" : "Alterar situação";

  return (
    <>
      <Button
        type="button"
        variant={unica === "cancelado" ? "destructive" : unica === "resolvido" ? "default" : "outline"}
        onClick={() => {
          setDoDialogo(opcoes);
          setAberto(true);
        }}
      >
        {rotulo}
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{rotulo}</DialogTitle>
            <DialogDescription>Situação atual: {STATUS_CHAMADO_LABEL[statusAtual]}.</DialogDescription>
          </DialogHeader>
          <FormStatus action={action} opcoes={doDialogo} exigeRelato={exigeRelato} fechar={() => setAberto(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function FormAssumir({ action, fechar }: { action: Acao; fechar: () => void }) {
  const [estado, formAction] = useActionState(async (prev: EstadoChamado, fd: FormData) => {
    const resultado = await action(prev, fd);
    if (resultado.ok) fechar();
    return resultado;
  }, {});
  return (
    <form action={formAction} onSubmit={enviarSemLimpar(formAction)} className="space-y-4">
      <ErroFormulario mensagem={estado.erro} />
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Voltar</DialogClose>
        <BotaoSalvar rotuloPendente="Aguarde…">Assumir</BotaoSalvar>
      </DialogFooter>
    </form>
  );
}

/** Assumir o chamado. Se já está com um colega, o diálogo diz com quem antes de trocar. */
export function AssumirChamado({ action, atendidoPor }: { action: Acao; atendidoPor: string | null }) {
  const [aberto, setAberto] = React.useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setAberto(true)}>
        Assumir
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{atendidoPor ? `Assumir no lugar de ${atendidoPor}?` : "Assumir este chamado?"}</DialogTitle>
            <DialogDescription>Você passa a ser o responsável e o solicitante vê o seu nome.</DialogDescription>
          </DialogHeader>
          <FormAssumir action={action} fechar={() => setAberto(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Atribuição de responsável (quem pode ver a lista de atendentes). */
export function AtribuirChamado({
  action,
  atendentes,
  responsavelAtual,
}: {
  action: Acao;
  atendentes: { id: string; nome: string; papel: AppRole }[];
  responsavelAtual: string | null;
}) {
  const [estado, formAction] = useActionState(action, {});
  if (atendentes.length === 0) return null;
  return (
    <form action={formAction} onSubmit={enviarSemLimpar(formAction)} noValidate className="space-y-2">
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      <Campo id="responsavel" label="Atribuir a">
        <div className="flex gap-2">
          {/* key: quando o responsável muda (aqui ou em "Assumir"), o campo mostra o novo */}
          <SelectNativo key={responsavelAtual ?? ""} id="responsavel" name="responsavel" defaultValue={responsavelAtual ?? ""}>
            <option value="">Escolher…</option>
            {atendentes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome} ({PAPEL_LABEL[a.papel]})
              </option>
            ))}
          </SelectNativo>
          <BotaoSalvar rotuloPendente="…" className="shrink-0">
            Atribuir
          </BotaoSalvar>
        </div>
      </Campo>
    </form>
  );
}

/** Quem atende corrige a urgência escolhida por quem abriu. */
export function AlterarPrioridade({ action, atual }: { action: Acao; atual: PrioridadeChamado }) {
  const [estado, formAction] = useActionState(action, {});
  return (
    <form action={formAction} onSubmit={enviarSemLimpar(formAction)} noValidate className="space-y-2">
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      <Campo id="prioridade-chamado" label="Prioridade">
        <div className="flex gap-2">
          <SelectNativo key={atual} id="prioridade-chamado" name="prioridade" defaultValue={atual}>
            {Object.entries(PRIORIDADE_LABEL).map(([valor, rotulo]) => (
              <option key={valor} value={valor}>
                {rotulo}
              </option>
            ))}
          </SelectNativo>
          <BotaoSalvar rotuloPendente="…" variant="outline" className="shrink-0">
            Mudar
          </BotaoSalvar>
        </div>
      </Campo>
    </form>
  );
}
