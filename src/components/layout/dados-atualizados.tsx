import { Suspense } from "react";
import { Aviso } from "@/components/layout/aviso";
import { atualizacaoDasFontes } from "@/lib/data/atualizacao";
import { mensagemDoErro } from "@/lib/data/consulta";
import type { Fonte, Frescor } from "@/lib/integracoes/frescor";
import { cn } from "@/lib/utils";

/** De onde vêm e de quando são os dados da tela. Não segura a página: entra quando a resposta chega. */
export function DadosAtualizados({ fontes, className }: { fontes: readonly Fonte[]; className?: string }) {
  return (
    <Suspense fallback={<p className={cn("mb-4 text-xs text-muted-foreground", className)}>Conferindo a data dos dados…</p>}>
      <Conteudo fontes={fontes} className={className} />
    </Suspense>
  );
}

async function Conteudo({ fontes, className }: { fontes: readonly Fonte[]; className?: string }) {
  const lista = await atualizacaoDasFontes(fontes).catch((e: unknown) => void console.error("[data dos dados]", mensagemDoErro(e)));
  return <DataDosDados lista={lista ?? null} className={className} />;
}

/** `lista` nula: a consulta falhou, e isso é dito em vez de sumir. */
export function DataDosDados({ lista, className }: { lista: Frescor[] | null; className?: string }) {
  if (!lista) return <p className={cn("mb-4 text-xs text-amber-800", className)}>Não foi possível consultar de quando são estes dados.</p>;
  const velhos = lista.filter((f) => f.velho);
  const novos = lista.filter((f) => !f.velho);
  return (
    <div className={cn("mb-4 space-y-2 empty:hidden", className)}>
      {velhos.length > 0 && (
        <Aviso tom="atencao" titulo="Dados desatualizados">
          <ul>
            {velhos.map((f) => (
              <li key={f.nome}>
                {f.nome}: {f.texto}.
              </li>
            ))}
          </ul>
          <p className="mt-0.5">A tela mostra o último dado válido, não o de agora.</p>
        </Aviso>
      )}
      {novos.length > 0 && <p className="text-xs text-muted-foreground">{novos.map((f) => `${f.nome}: ${f.texto}`).join(" · ")}</p>}
    </div>
  );
}
