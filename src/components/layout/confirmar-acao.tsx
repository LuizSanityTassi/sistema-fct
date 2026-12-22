"use client";

import * as React from "react";
import { unstable_rethrow } from "next/navigation";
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

/** O que a Server Action pode devolver: com `erro`, o diálogo continua aberto e mostra a mensagem. */
export type ResultadoAcao = { erro?: string | null } | void;

type Props = {
  titulo: string;
  descricao: string;
  rotuloBotao: string;
  rotuloConfirmar?: string;
  variant?: "outline" | "destructive" | "ghost";
  /** "xs" ou "sm" para o botão dentro de tabela e lista. */
  tamanho?: "default" | "sm" | "xs";
  /** Server Action que recebe os campos ocultos. */
  action: (formData: FormData) => Promise<ResultadoAcao>;
  campos?: Record<string, string>;
  /** Campos extras dentro do formulário (ex.: uma opção marcável). */
  children?: React.ReactNode;
};

/** Botão que abre um diálogo de confirmação antes de executar uma Server Action. */
export function ConfirmarAcao({
  titulo,
  descricao,
  rotuloBotao,
  rotuloConfirmar,
  variant = "outline",
  tamanho = "default",
  action,
  campos = {},
  children,
}: Props) {
  const [aberto, setAberto] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  const [pendente, iniciar] = React.useTransition();

  const abrir = (v: boolean) => {
    if (pendente) return; // enquanto grava, fechar esconderia o resultado
    setErro(null);
    setAberto(v);
  };

  return (
    <>
      <Button type="button" variant={variant} size={tamanho} onClick={() => abrir(true)}>
        {rotuloBotao}
      </Button>
      <Dialog open={aberto} onOpenChange={abrir}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
            <DialogDescription>{descricao}</DialogDescription>
          </DialogHeader>
          <form
            action={(fd) =>
              iniciar(async () => {
                setErro(null);
                try {
                  const r = await action(fd);
                  if (r?.erro) setErro(r.erro);
                  else setAberto(false);
                } catch (e) {
                  unstable_rethrow(e); // redirect() e notFound() seguem o caminho do Next
                  setErro("Não deu para confirmar se terminou. Atualize a página e confira antes de tentar de novo.");
                }
              })
            }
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
