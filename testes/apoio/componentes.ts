import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

// O happy-dom limpa o formulário e só depois dispara "reset". Pela norma do HTML é o contrário: o evento vem antes e, se for
// cancelado, nada é limpo (https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#resetting-a-form).
const limpar = HTMLFormElement.prototype.reset;
HTMLFormElement.prototype.reset = function (this: HTMLFormElement) {
  if (!this.dispatchEvent(new Event("reset", { bubbles: true, cancelable: true }))) return;
  const disparar = this.dispatchEvent;
  this.dispatchEvent = () => true; // o evento já foi disparado acima
  try {
    limpar.call(this);
  } finally {
    this.dispatchEvent = disparar;
  }
};

// Em requestSubmit() sem botão, o happy-dom diz que quem enviou foi o próprio formulário; pela norma o evento sai sem botão
// (submitterButton nulo). O React monta o FormData a partir dele e quebraria.
window.addEventListener(
  "submit",
  (e) => {
    if ((e as SubmitEvent).submitter === (e.target as Element)) Object.defineProperty(e, "submitter", { value: null });
  },
  true,
);

// com a máquina ocupada, 1 segundo (o padrão) não dá para esperar a tela mudar
configure({ asyncUtilTimeout: 5000 });
