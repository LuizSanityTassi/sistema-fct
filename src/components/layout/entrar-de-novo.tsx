import { cn } from "cn";

/**
 * O login venceu no meio do uso (uma chamada da tela voltou 401): leva para o login e, depois dele, de volta para esta tela.
 * Use ao lado de "Seu login venceu." Só aparece depois de uma resposta do servidor, então já está no navegador.
 */
export function EntrarDeNovo({ className }: { className?: string }) {
  const voltar = typeof window === "undefined" ? "/portal" : window.location.pathname + window.location.search;
  return (
    <a href={`/login?voltar=${encodeURIComponent(voltar)}`} className={cn("font-medium underline underline-offset-2", className)}>
      Entrar de novo
    </a>
  );
}
