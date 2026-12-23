import { CloudOff } from "lucide-react";
import { cn } from "cn";
import { EstadoVazio } from "@/components/layout/painel";
import { TentarDeNovo } from "@/components/layout/tentar-de-novo";

/** Lugar de um bloco cuja consulta falhou. Diferente de "vazio": aqui não se sabe o que há. `oque` completa "Não consegui consultar…". */
export function Indisponivel({ oque, className }: { oque: string; className?: string }) {
  return (
    <div role="alert" className={cn("border-t", className)}>
      <EstadoVazio compacto icone={CloudOff} titulo={`Não consegui consultar ${oque}`} descricao="O resto da tela não foi afetado." acao={<TentarDeNovo />} />
    </div>
  );
}
