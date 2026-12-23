"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { avisar } from "@/lib/avisar";
import { useAcao, type AcaoDeBotao } from "./usar-acao";

type Props = Omit<React.ComponentProps<typeof Button>, "onClick" | "type" | "action"> & {
  /** Server Action que recebe os campos. Devolve `{ erro }` quando não der certo. */
  action: AcaoDeBotao;
  campos?: Record<string, string>;
  /** Frase do aviso quando dá certo (a ação também pode devolver `ok`). */
  sucesso?: string;
  rotuloPendente?: React.ReactNode;
};

/**
 * Botão que roda uma Server Action na hora, sem perguntar. Para o que não dá para desfazer, use ConfirmarAcao.
 * Enquanto roda não aceita outro clique; se der errado, o motivo aparece num aviso que só some quando a pessoa fecha.
 */
export function BotaoAcao({ action, campos = {}, sucesso, rotuloPendente, disabled, children, variant = "outline", ...props }: Props) {
  const { rodar, pendente, erro, limparErro } = useAcao(action, { sucesso });
  React.useEffect(() => {
    if (!erro) return;
    avisar("Não deu certo", { tom: "perigo", descricao: erro });
    limparErro();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando chega um erro novo
  }, [erro]);
  return (
    <Button
      type="button"
      variant={variant}
      disabled={disabled || pendente}
      aria-busy={pendente || undefined}
      onClick={() => {
        const fd = new FormData();
        for (const [k, v] of Object.entries(campos)) fd.set(k, v);
        rodar(fd);
      }}
      {...props}
    >
      {pendente && rotuloPendente ? rotuloPendente : children}
    </Button>
  );
}
