import * as React from "react";

/**
 * Envio de formulário com Server Action sem perder o que a pessoa digitou.
 * O React 19 zera o formulário quando ele mesmo dispara a `action`, inclusive quando ela devolve erro: os campos soltos
 * voltam ao valor inicial e o <select> controlado cai na primeira opção (um chamado de Manutenções saía como Admissão).
 * Chamando a ação no onSubmit, dentro de uma transição, esse reset não acontece. Mantenha também `action={enviar}` no
 * <form>, para o envio feito antes de a página carregar o JavaScript. O BotaoSalvar continua mostrando "Salvando…".
 * Quem quiser limpar depois de dar certo chama form.reset().
 */
export const enviarSemLimpar = (enviar: (fd: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const fd = new FormData(e.currentTarget);
  React.startTransition(() => enviar(fd));
};
