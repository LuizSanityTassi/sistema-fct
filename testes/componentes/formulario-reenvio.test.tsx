import "../apoio/componentes";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useActionState, useLayoutEffect, useRef } from "react";
import { expect, it, vi } from "vitest";
import { Formulario } from "@/components/form/formulario";

/** Reenvia no mesmo instante em que o erro aparece: é o clique mais rápido possível depois da resposta. */
function Reenvia({ erro }: { erro?: string }) {
  const campo = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (erro === "Primeira recusa.") campo.current?.form?.requestSubmit();
  }, [erro]);
  return <input ref={campo} name="nome" />;
}

it("assim que a resposta aparece, dá para enviar de novo", async () => {
  const enviar = vi.fn(async (anterior: { erro?: string }) => ({ erro: anterior.erro ? "Segunda recusa." : "Primeira recusa." }));
  function Tela() {
    const [estado, action] = useActionState(enviar, {} as { erro?: string });
    return (
      <Formulario estado={estado} action={action}>
        <p>{estado.erro}</p>
        <Reenvia erro={estado.erro} />
        <button>Salvar</button>
      </Formulario>
    );
  }
  render(<Tela />);
  fireEvent.click(screen.getByRole("button"));
  await waitFor(() => expect(enviar).toHaveBeenCalledTimes(2));
  expect(await screen.findByText("Segunda recusa.")).toBeTruthy();
});
