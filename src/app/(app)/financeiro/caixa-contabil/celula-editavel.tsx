"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useAcao } from "@/components/form/usar-acao";
import { numeroParaConta } from "@/lib/financeiro/conta";
import type { RespostaCelula } from "./actions";

type Props = {
  action: (fd: FormData) => Promise<RespostaCelula>;
  campos: Record<string, string>;
  /** o que é este valor, para quem não vê a tabela: linha, mês e empresa ou unidade (ex.: "Aluguel, outubro de 2026") */
  rotulo: string;
  valorAtual?: number | null; // valor manual gravado (null = automático) — telas sem conta (caixa, orçamento)
  /** caixa contábil: valor que aparece na célula; ao clicar vem escrito para continuar a conta (ex.: +200) */
  base?: number | null;
  conta?: string | null; // memória de cálculo gravada (ex.: 348300+200-100)
  /** no total: ajuste feito numa filial/grupo de baixo que já está somado aqui (ex.: "F001: 71.358,56 → 76.014,91") */
  deBaixo?: string;
  exibicao: string; // texto mostrado quando não está editando
  automatico?: string; // dica do valor automático
  ajustado?: boolean;
  /** pinta de amarelo a célula ajustada (no caixa contábil só o administrador vê; pedido do usuário) */
  destacar?: boolean;
  classe?: string;
  podeEditar: boolean;
  /** dica ao passar o mouse (no lugar da padrão) e texto do campo vazio — ex.: célula que edita um ajuste somado */
  dicaEditar?: string;
  /** dica do campo aberto (no lugar da padrão) — ex.: na DRE, apagar zera em vez de voltar ao automático */
  dicaCampo?: string;
  placeholder?: string;
};

/**
 * Célula editável: clique (ou Enter) para digitar; Enter/sair salva, Esc desiste; vazio volta ao automático. No caixa
 * contábil (com `base`), ao abrir a célula mostra o valor (ou a conta) que já tem: dá para continuar a conta como numa
 * planilha — "+200", "-100" — e a conta fica guardada como memória de cálculo.
 */
export function CelulaEditavel(props: Props) {
  // outro dia, outro mês ou outra filial é outra célula: não herda o erro nem o texto digitado
  return <Celula key={JSON.stringify(props.campos)} {...props} />;
}

function Celula({ action, campos, rotulo, valorAtual, base, conta, deBaixo, exibicao, automatico, ajustado: ajustadoGravado, destacar = true, classe, podeEditar, dicaEditar, dicaCampo, placeholder }: Props) {
  const router = useRouter();
  const ajustado = ajustadoGravado && destacar;
  const [editando, setEditando] = React.useState(false);
  const [texto, setTexto] = React.useState("");
  const { rodar, pendente, erro, limparErro } = useAcao(async (fd) => ({ erro: (await action(fd)).erro }), { aoTerminar: () => router.refresh() });
  const botao = React.useRef<HTMLButtonElement>(null);
  const devolverFoco = React.useRef(false);
  React.useEffect(() => {
    if (!editando && devolverFoco.current) botao.current?.focus();
    devolverFoco.current = false;
  }, [editando]);
  const comConta = base !== undefined;
  const inicial = conta ?? (valorAtual != null ? numeroParaConta(valorAtual) : comConta && base ? numeroParaConta(base) : "");

  const abrir = () => {
    if (!podeEditar || pendente) return;
    setTexto(erro ? texto : inicial); // não salvou: volta com o que foi digitado, para corrigir
    limparErro();
    setEditando(true);
  };
  const salvar = () => {
    if (!editando) return;
    setEditando(false);
    let t = texto.trim();
    if (t === inicial.trim()) return;
    // apagou o número e começou com + × ÷: continua a conta a partir do valor que estava na célula
    if (comConta && /^[+*/×÷]/.test(t) && base != null) t = `${numeroParaConta(base)}${t}`;
    const fd = new FormData();
    for (const [k, v] of Object.entries(campos)) fd.set(k, v);
    fd.set("valor", t);
    rodar(fd);
  };

  if (editando) {
    return (
      <td className={`p-1 text-right ${classe ?? ""}`}>
        <input
          autoFocus
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
          onBlur={salvar}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            devolverFoco.current = true;
            if (e.key === "Enter") salvar();
            else setEditando(false);
          }}
          aria-label={rotulo}
          placeholder={placeholder ?? automatico ?? "—"}
          title={dicaCampo ?? (comConta ? "Digite o valor ou continue a conta: +200, -100, *2… Apague tudo para voltar ao automático." : undefined)}
          className={`${comConta ? "w-40" : "w-28"} rounded border border-input bg-background px-1.5 py-0.5 text-right text-xs text-foreground`}
          inputMode={comConta ? "text" : "decimal"}
        />
      </td>
    );
  }
  const dica = [conta ? `Memória de cálculo: ${conta}` : null, deBaixo ? `Inclui ajuste feito em ${deBaixo} — para desfazer, apague lá (nesta tela não sai).` : null].filter(Boolean).join("\n") || null;
  const comoEditar =
    dicaEditar ??
    (ajustado
      ? `Ajuste manual — clique para editar; apague para voltar ao automático (${automatico ?? "—"})`
      : comConta
        ? "Clique para ajustar: digite o valor ou continue a conta (ex.: +200 ou -100)"
        : "Clique para ajustar manualmente");
  const notas = [deBaixo && "tem ajuste feito numa filial", conta && `memória de cálculo: ${conta}`, ajustado && "digitado à mão"].filter(Boolean);
  const conteudo = (
    <>
      {deBaixo && <span role="img" aria-label="tem ajuste feito numa filial" className="mr-1 inline-block size-1.5 rounded-full bg-sky-500 align-middle" />}
      {conta && (
        <span role="img" aria-label={`memória de cálculo: ${conta}`} className="mr-1 align-super text-[9px] font-normal opacity-60">
          ƒ
        </span>
      )}
      {exibicao}
    </>
  );
  return (
    <td
      onClick={abrir}
      title={(podeEditar ? [dica, comoEditar].filter(Boolean).join("\n") : dica) ?? undefined}
      aria-busy={pendente || undefined}
      className={`px-2 py-1 text-right tabular-nums ${podeEditar ? "cursor-pointer hover:bg-muted/60" : ""} ${ajustado ? "bg-fct-yellow/25 font-semibold shadow-[inset_2px_0_0_var(--color-fct-yellow)]" : ""} ${pendente ? "opacity-50" : ""} ${classe ?? ""}`}
    >
      {/* o clique em qualquer ponto da célula vale (sobe para o td); o botão é o caminho do teclado e do leitor de tela */}
      {podeEditar ? (
        <button ref={botao} type="button" aria-label={[`${rotulo}: ${exibicao}`, ...notas].join(", ")} className="cursor-pointer rounded-sm focus-visible:outline-current">
          {conteudo}
        </button>
      ) : (
        conteudo
      )}
      {erro && (
        <span role="alert" className="mt-1 ml-auto block w-max max-w-44 rounded border border-red-300 bg-red-50 px-1.5 py-1 text-left text-xs font-normal whitespace-normal text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          {erro}
        </span>
      )}
    </td>
  );
}
