"use client";

import * as React from "react";
import { useAcao, type AcaoDeBotao } from "@/components/form/usar-acao";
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

/** Com `erro`, o diálogo continua aberto e mostra a mensagem. */
export type { ResultadoAcao } from "@/components/form/usar-acao";

type Props = {
  titulo: string;
  descricao: string;
  rotuloBotao: string;
  /** Nome completo para leitor de tela quando o mesmo botão se repete na lista (ex.: "Tirar ICMS do rateio"). */
  rotuloAcessivel?: string;
  rotuloConfirmar?: string;
  variant?: "outline" | "destructive" | "ghost";
  /** "xs" ou "sm" para o botão dentro de tabela e lista. */
  tamanho?: "default" | "sm" | "xs";
  /** Server Action que recebe os campos ocultos. */
  action: AcaoDeBotao;
  campos?: Record<string, string>;
  /** Frase do aviso rápido quando dá certo (a ação também pode devolver `ok`). */
  sucesso?: string;
  /** Campos extras dentro do formulário (ex.: uma opção marcável). */
  children?: React.ReactNode;
};

/** Botão que abre um diálogo de confirmação antes de executar uma Server Action. */
export function ConfirmarAcao({
  titulo,
  descricao,
  rotuloBotao,
  rotuloAcessivel,
  rotuloConfirmar,
  variant = "outline",
  tamanho = "default",
  action,
  campos = {},
  sucesso,
  children,
}: Props) {
  const [aberto, setAberto] = React.useState(false);
  const { rodar, pendente, erro, limparErro } = useAcao(action, { sucesso, aoTerminar: () => setAberto(false) });

  const abrir = (v: boolean) => {
    if (pendente) return; // enquanto grava, fechar esconderia o resultado
    limparErro();
    setAberto(v);
  };

  return (
    <>
      <Button type="button" variant={variant} size={tamanho} aria-label={rotuloAcessivel} onClick={() => abrir(true)}>
        {rotuloBotao}
      </Button>
      <Dialog open={aberto} onOpenChange={abrir}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
            <DialogDescription>{descricao}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault(); // sem `action` no <form>: o React limparia as opções marcadas mesmo quando dá erro
              rodar(new FormData(e.currentTarget));
            }}
          >
            {Object.entries(campos).map(([nome, valor]) => (
              <input key={nome} type="hidden" name={nome} value={valor} />
            ))}
            {children}
            {erro && (
              <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                {erro}
              </p>
            )}
            <DialogFooter>
              <DialogClose disabled={pendente} render={<Button type="button" variant="outline" />}>
                Cancelar
              </DialogClose>
              <Button
                type="submit"
                variant={variant === "destructive" ? "destructive" : "default"}
                disabled={pendente}
              >
                {pendente ? "Aguarde…" : (rotuloConfirmar ?? rotuloBotao)}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
