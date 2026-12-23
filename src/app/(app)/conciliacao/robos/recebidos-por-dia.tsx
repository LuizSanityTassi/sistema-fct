import { Indisponivel } from "@/components/layout/indisponivel";
import { DIAS_DIARIO } from "@/lib/data/robos";
import { formatarDataHora, pluralizar } from "@/lib/formatos";
import { diaBrasil, FUSO_BRASIL } from "@/lib/validacao/datas";

export type ArquivoRecebido = { id: string; nome: string; enviado_em: string; meta: unknown };

/** "agora", "há 25 min", "há 3 h", "há 2 dias" — a partir de agora. */
export function tempoDesde(iso: string | null | undefined, agora: Date) {
  if (!iso) return "nunca";
  const min = Math.floor((agora.getTime() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} dias`;
}

const NOME_DIA = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO_BRASIL, weekday: "short", day: "2-digit", month: "2-digit" });

/** Boletos lidos do arquivo; null nos arquivos antigos, que não guardavam a quantidade. */
function boletosDe(meta: unknown) {
  const n = Number((meta as { qtd?: number | string } | null)?.qtd ?? Number.NaN);
  return Number.isFinite(n) ? n : null;
}

/**
 * Tela diária: quantos retornos chegaram por dia e quanto tempo faz do último contato do agente. `arquivos` null = a consulta
 * falhou (não se sabe se chegou algo); lista vazia = não chegou nada. `ultimo` vale mesmo quando é mais antigo que a lista.
 */
export function RecebidosPorDia({ arquivos, ultimo, ultimoContato, agora }: { arquivos: ArquivoRecebido[] | null; ultimo: string | null; ultimoContato: string | null; agora: Date }) {
  if (!arquivos) return <Indisponivel oque="os retornos recebidos por dia" className="mt-4" />;
  const porDia = new Map<string, ArquivoRecebido[]>();
  for (const a of arquivos) {
    const d = diaBrasil(new Date(a.enviado_em));
    const lista = porDia.get(d);
    if (lista) lista.push(a);
    else porDia.set(d, [a]);
  }
  const dias = [...porDia.keys()].sort().reverse();

  return (
    <div className="mt-4 border-t pt-3 text-sm">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <p className="sobrescrito">Recebidos por dia</p>
        {ultimoContato !== null && (
          <p className="text-xs">
            Último contato do agente: <strong className="tabular-nums">{tempoDesde(ultimoContato, agora)}</strong>
            <span className="text-muted-foreground"> ({formatarDataHora(ultimoContato)})</span>
          </p>
        )}
        <p className="text-xs">
          Último retorno recebido: <strong className="tabular-nums">{tempoDesde(ultimo, agora)}</strong>
        </p>
      </div>

      {dias.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nenhum retorno recebido pelo agente nos últimos {DIAS_DIARIO} dias.</p>
      ) : (
        <ul className="space-y-1">
          {dias.map((d) => {
            const itens = porDia.get(d)!;
            const boletos = itens.map((i) => boletosDe(i.meta));
            const total = boletos.every((b) => b !== null) ? boletos.reduce<number>((s, b) => s + b!, 0) : null;
            return (
              <li key={d} className="flex flex-wrap items-baseline gap-x-2 text-xs">
                <span className="w-24 shrink-0 font-medium capitalize tabular-nums">{NOME_DIA.format(new Date(`${d}T12:00:00Z`))}</span>
                <span className="tabular-nums">
                  {pluralizar(itens.length, "arquivo", "arquivos")}
                  {total !== null && ` · ${total === 0 ? "nenhum boleto" : pluralizar(total, "boleto", "boletos")}`}
                </span>
                <span className="min-w-0 break-all text-muted-foreground">{itens.map((i) => i.nome).join(", ")}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
