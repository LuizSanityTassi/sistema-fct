import { Indisponivel } from "@/components/layout/indisponivel";
import { LinkPainel, Painel } from "@/components/layout/painel";

/** Painel de uma aba da ficha: `dados` nulo é consulta que falhou (e isso aparece), lista vazia é "não há". */
export function Bloco<T>({
  titulo,
  descricao,
  origem,
  oque,
  dados,
  vazio,
  children,
}: {
  titulo: string;
  descricao?: React.ReactNode;
  /** A tela de onde vêm os dados, para abrir o registro original. */
  origem?: { href: string; texto: string };
  /** Completa "Não consegui consultar…". */
  oque: string;
  dados: T | null;
  /** Frase para quando não há nada; `undefined` = mostra o conteúdo. */
  vazio?: string;
  children: (dados: T) => React.ReactNode;
}) {
  const nada = Array.isArray(dados) && dados.length === 0;
  return (
    <Painel titulo={titulo} descricao={descricao} acao={origem && <LinkPainel href={origem.href}>{origem.texto}</LinkPainel>}>
      {dados === null ? <Indisponivel oque={oque} /> : nada && vazio ? <p className="border-t px-5 py-6 text-sm text-muted-foreground">{vazio}</p> : children(dados)}
    </Painel>
  );
}
