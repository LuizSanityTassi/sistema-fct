// Avisos de um boleto fora do padrão. Banco, CNPJ e fornecedor novo avisam até alguém conferir com o fornecedor e liberar aqui.
import { Campo } from "@/components/form/campo";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { Ponto } from "@/components/layout/status";
import { Input } from "@/components/ui/input";
import { anomaliaGrave, type AvisoDoBoleto, type TipoAviso } from "@/lib/conciliacao/anomalias";
import { formatarDataHora } from "@/lib/formatos";
import { liberarAviso } from "./actions";

const LIBERAR: Record<TipoAviso, { titulo: string; oque: string }> = {
  banco: { titulo: "Liberar este banco?", oque: "os boletos deste fornecedor emitidos por este banco deixam de avisar e de travar o envio ao Omie" },
  cnpj: { titulo: "Liberar este CNPJ?", oque: "os boletos deste fornecedor com este CNPJ deixam de avisar" },
  fornecedor: { titulo: "Liberar este fornecedor?", oque: "os boletos dele deixam de avisar que é um fornecedor novo" },
};

type Props = {
  avisos: AvisoDoBoleto[];
  /** O item gravado que tem o aviso: é dele que a ação lê o que vai liberar. */
  conciliacao: string | null;
  chave: string | null;
  fornecedor: string | null;
  /** Quem concilia pode liberar; os outros só veem. */
  podeLiberar: boolean;
};

export function AvisosBoleto({ avisos, conciliacao, chave, fornecedor, podeLiberar }: Props) {
  if (!avisos.length) return null;
  return (
    <ul className="mt-0.5 grid gap-1 text-xs">
      {avisos.map(({ texto, tipo, liberacao }) =>
        liberacao ? (
          <li key={texto} className="text-muted-foreground">
            <Ponto tom="sucesso" className="mr-1.5" />
            {texto}. Conferido e liberado por {liberacao.quem ?? "—"} em {formatarDataHora(liberacao.liberado_em)}
            {liberacao.observacao ? `: ${liberacao.observacao}` : ""}
          </li>
        ) : (
          <li key={texto} className={anomaliaGrave(texto) ? "font-semibold text-red-700" : "text-orange-800"}>
            <Ponto tom={anomaliaGrave(texto) ? "perigo" : "alerta"} className="mr-1.5" />
            {texto}
            {tipo && podeLiberar && conciliacao && chave && (
              <span className="ml-2 inline-block align-middle">
                <ConfirmarAcao
                  titulo={LIBERAR[tipo].titulo}
                  descricao={`${fornecedor ?? "Fornecedor"}: ${texto}. Confirme com o fornecedor por um contato que você já tinha, e não pelo que está no boleto. Depois de liberado, ${LIBERAR[tipo].oque}. Dá para desfazer na ficha do fornecedor.`}
                  rotuloBotao="Conferi, liberar"
                  rotuloAcessivel={`Conferi, liberar: ${fornecedor ?? "fornecedor"}, ${texto}`}
                  rotuloConfirmar="Liberar"
                  tamanho="xs"
                  action={liberarAviso}
                  campos={{ conciliacao, chave, tipo }}
                >
                  <Campo id={`liberar-${tipo}-${chave}`} label="Como você conferiu" dica="Opcional. Ex.: confirmado por telefone com o financeiro do fornecedor." className="mb-4 font-normal text-foreground">
                    <Input id={`liberar-${tipo}-${chave}`} name="observacao" maxLength={300} autoComplete="off" />
                  </Campo>
                </ConfirmarAcao>
              </span>
            )}
          </li>
        ),
      )}
    </ul>
  );
}
