import Link from "next/link";
import { ArrowLeft, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Endereço que não existe, ou registro excluído ou fora do alcance de quem abriu (a resposta é a mesma, para não revelar qual). */
export function NaoEncontrado() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center py-12 text-center sm:py-20">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <SearchX className="size-5" aria-hidden />
      </span>
      <h1 className="mt-5 text-xl text-balance">Não encontrei o que você procura</h1>
      <p className="mt-2 text-sm text-balance text-muted-foreground">O endereço pode estar errado, o registro pode ter sido excluído ou você não tem acesso a ele.</p>
      <Button className="mt-6" variant="outline" nativeButton={false} render={<Link href="/portal" />}>
        <ArrowLeft data-icon="inline-start" aria-hidden />
        Voltar ao início
      </Button>
    </div>
  );
}
