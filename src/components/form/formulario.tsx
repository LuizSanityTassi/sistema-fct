"use client";

import * as React from "react";
import { useFormStatus } from "react-dom";

/** O que as ações de formulário devolvem: `erro` geral e `erros` por campo. Sem nenhum dos dois, deu certo. */
type Resultado = { erro?: string | null; erros?: Record<string, string | undefined> | string[] | null };

const falhou = (r: Resultado) => !!r.erro || Object.values(r.erros ?? {}).some(Boolean);

type Props = React.ComponentProps<"form"> & {
  /** Estado devolvido pelo useActionState da ação deste formulário. */
  estado: Resultado;
  /**
   * Quando dá certo e a pessoa continua na tela: "renovar" volta os campos para os valores iniciais (já atualizados pelo
   * servidor, ou vazios num cadastro novo); "manter" deixa como estão.
   */
  aoSalvar?: "renovar" | "manter";
};

/**
 * Formulário de uma Server Action.
 *
 * O React limpa o <form> quando a ação termina, MESMO se ela devolver erro. A pessoa perdia o que digitou e um <select>
 * controlado voltava para a primeira opção sem o componente saber: em Usuários, o papel escolhido virava Administrador e o
 * segundo envio gravava isso. Aqui a limpeza automática não acontece: com erro, tudo fica como estava e o foco vai para o
 * primeiro campo a corrigir. Enquanto a ação roda, um segundo envio (Enter repetido, clique duplo) é ignorado.
 */
export function Formulario({ estado, aoSalvar = "renovar", onSubmit, onReset, ref, children, ...props }: Props) {
  const form = React.useRef<HTMLFormElement>(null);
  const enviando = React.useRef(false);
  React.useImperativeHandle(ref, () => form.current as HTMLFormElement);

  // trocar a chave refaz os campos com os valores iniciais; feito no mesmo desenho em que o resultado chega
  const [anterior, setAnterior] = React.useState(estado);
  const [versao, setVersao] = React.useState(0);
  if (estado !== anterior) {
    setAnterior(estado);
    if (aoSalvar === "renovar" && !falhou(estado)) setVersao(versao + 1);
  }

  const inicial = React.useRef(estado);
  React.useEffect(() => {
    if (estado === inicial.current || !falhou(estado)) return;
    const campo = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not([type="hidden"]):not(:disabled)');
    if (campo) campo.focus();
    else form.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "nearest" });
  }, [estado]);

  return (
    <form
      {...props}
      ref={form}
      onSubmit={(e) => {
        if (enviando.current) e.preventDefault();
        else onSubmit?.(e);
      }}
      onReset={(e) => {
        e.preventDefault();
        onReset?.(e);
      }}
    >
      <Envio enviandoRef={enviando} />
      <React.Fragment key={versao}>{children}</React.Fragment>
    </form>
  );
}

/** Anota se a ação deste formulário está rodando (useFormStatus só funciona dentro do <form>). No mesmo instante em que a tela muda: depois disso, um envio logo após a resposta seria ignorado. */
function Envio({ enviandoRef }: { enviandoRef: React.RefObject<boolean> }) {
  const { pending } = useFormStatus();
  React.useLayoutEffect(() => {
    enviandoRef.current = pending;
  }, [pending, enviandoRef]);
  return null;
}
