import { formatarDataHora } from "@/lib/formatos";

export type ArquivoRecebido = { id: string; nome: string; enviado_em: string; meta: unknown };

const FUSO = "America/Sao_Paulo";

/** Dia no fuso de São Paulo, no formato AAAA-MM-DD (para agrupar). */
function diaDe(iso: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** "agora", "há 25 min", "há 3 h", "há 2 dias" — a partir de agora. */
export function tempoDesde(iso: string | null | undefined, agora: Date = new Date()) {
  if (!iso) return "nunca";
  const min = Math.floor((agora.getTime() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} dias`;
}

const NOME_DIA = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, weekday: "short", day: "2-digit", month: "2-digit" });

/** Tela diária: quantos retornos chegaram por dia e quanto tempo faz do último contato do agente. */
export function RecebidosPorDia({ arquivos, ultimoContato }: { arquivos: ArquivoRecebido[]; ultimoContato: string | null }) {
  const porDia = new Map<string, ArquivoRecebido[]>();
  for (const a of arquivos) {
    const d = diaDe(a.enviado_em);
    porDia.set(d, [...(porDia.get(d) ?? []), a]);
  }
  const dias = [...porDia.keys()].sort().reverse();
  const ultimoArquivo = arquivos.length ? arquivos.reduce((m, a) => (a.enviado_em > m ? a.enviado_em : m), arquivos[0].enviado_em) : null;

  return (
    <div className="mt-4 border-t pt-3 text-sm">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <p className="sobrescrito">Recebidos por dia</p>
        {ultimoContato !== null && (
          <p className="text-xs">
            Último contato do agente: <strong className="tabular-nums">{tempoDesde(ultimoContato)}</strong>
            <span className="text-muted-foreground"> ({formatarDataHora(ultimoContato)})</span>
          </p>
        )}
        <p className="text-xs">
          Último retorno recebido: <strong className="tabular-nums">{tempoDesde(ultimoArquivo)}</strong>
        </p>
      </div>

      {dias.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nenhum retorno recebido pelo agente nos últimos 60 dias.</p>
      ) : (
        <ul className="space-y-1">
          {dias.map((d) => {
            const itens = porDia.get(d)!;
            const [a, m, dd] = d.split("-").map(Number);
            const rotulo = NOME_DIA.format(new Date(Date.UTC(a, m - 1, dd, 12)));
            return (
              <li key={d} className="flex flex-wrap items-baseline gap-x-2 text-xs">
                <span className="w-24 shrink-0 font-medium capitalize tabular-nums">{rotulo}</span>
                <span className="tabular-nums">{itens.length} {itens.length === 1 ? "arquivo" : "arquivos"}</span>
                <span className="text-muted-foreground">{itens.map((i) => i.nome).join(", ")}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
