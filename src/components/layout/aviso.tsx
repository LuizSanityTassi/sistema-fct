import { CircleCheckBig, Info, OctagonAlert, TriangleAlert, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { TentarDeNovo } from "@/components/layout/tentar-de-novo";
import { TOM } from "@/lib/tons";

type TomAviso = "info" | "sucesso" | "atencao" | "perigo";
const ICONE: Record<TomAviso, LucideIcon> = { info: Info, sucesso: CircleCheckBig, atencao: TriangleAlert, perigo: OctagonAlert };

/** Aviso dentro da tela: ícone, frase e, se houver, a ação para resolver. Atenção e perigo são lidos na hora pelo leitor de tela. */
export function Aviso({
  tom = "info",
  titulo,
  acao,
  className,
  children,
}: {
  tom?: TomAviso;
  titulo?: React.ReactNode;
  acao?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  const Icone = ICONE[tom];
  return (
    <div role={tom === "atencao" || tom === "perigo" ? "alert" : "status"} className={cn("flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl border px-4 py-2.5 text-sm", TOM[tom], className)}>
      <Icone className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 basis-56">
        {titulo && <p className="font-semibold">{titulo}</p>}
        {children && <div className={cn("break-words", titulo && "mt-0.5")}>{children}</div>}
      </div>
      {acao && <div className="shrink-0">{acao}</div>}
    </div>
  );
}

const lista = new Intl.ListFormat("pt-BR", { type: "conjunction" });

/** Parte das leituras da tela falhou (`falhas` do criarLeitor): diz o que faltou, para "—" não ser lido como zero. */
export function AvisoFalhas({ falhas, className }: { falhas: string[]; className?: string }) {
  if (!falhas.length) return null;
  return (
    <Aviso tom="atencao" className={className} acao={<TentarDeNovo />}>
      Não consegui consultar agora: {lista.format(falhas)}. O resto da tela não foi afetado.
    </Aviso>
  );
}
