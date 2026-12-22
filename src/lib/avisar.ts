import { Toast } from "@base-ui/react/toast";

export type TomAvisoRapido = "sucesso" | "info" | "atencao" | "perigo";

/** Fila dos avisos rápidos (canto da tela). Quem desenha é o AvisosRapidos, dentro do AppShell. */
export const filaDeAvisos = Toast.createToastManager();

/**
 * Aviso rápido no canto da tela, para o que não tem lugar próprio na página (botão numa linha de tabela, ação em lote). Sucesso e
 * informação somem sozinhos; erro fica até a pessoa fechar. Dentro de um formulário, use ErroFormulario e AvisoSucesso.
 */
export function avisar(titulo: string, { tom = "sucesso", descricao }: { tom?: TomAvisoRapido; descricao?: string } = {}) {
  const grave = tom === "perigo" || tom === "atencao";
  filaDeAvisos.add({ title: titulo, description: descricao, type: tom, timeout: grave ? 0 : 5000, priority: grave ? "high" : "low" });
}
