import { NaoEncontrado } from "@/components/layout/nao-encontrado";

export const metadata = { title: "Não encontrado" };

export default function PaginaNaoEncontrada() {
  return (
    <main id="conteudo" className="flex min-h-screen items-center justify-center bg-background px-4">
      <NaoEncontrado />
    </main>
  );
}
