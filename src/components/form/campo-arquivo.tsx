"use client";

import * as React from "react";
import { CircleCheck, FileText, LoaderCircle, RotateCw, TriangleAlert, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { campoDaEntrada, escreverReferencia, LIMITE_NO_FORMULARIO } from "@/lib/arquivos/entrada";
import { enviarParaEntrada } from "@/lib/arquivos/enviar";
import { aceitos, erroDoArquivo, resumoDaRegra, tamanhoLegivel, type RegraArquivo } from "@/lib/arquivos/regras";
import { cn } from "@/lib/utils";

/** "junto": o envio direto não está disponível e o arquivo vai dentro do formulário. */
type Item = { id: number; arquivo: File; situacao: "enviando" | "pronto" | "junto" | "erro"; caminho?: string; motivo?: string; repetir?: boolean };

type Props = Omit<React.ComponentProps<"input">, "type" | "accept" | "value" | "defaultValue" | "onChange" | "name" | "size"> & {
  name: string;
  regra: RegraArquivo;
  /** Token do link de contratação, para quem envia sem login. */
  convite?: string;
  /** Prepara o arquivo antes do envio (ex.: `reduzirFoto`). */
  preparar?: (arquivo: File) => Promise<File>;
  /** Avisa a tela quando a escolha muda. */
  aoMudar?: (arquivos: File[]) => void;
};

/**
 * Campo de arquivo dos formulários. O arquivo sai para o Storage assim que é escolhido (a Vercel recusa formulário acima de
 * 4,5 MB) e o formulário leva só a referência; no servidor, `receberArquivo(s)` devolve o arquivo. Tipo e tamanho são conferidos
 * na hora. Se a ação voltar com erro, o arquivo continua escolhido. Enquanto envia, ou se um envio falhou, o formulário não sai.
 */
export function CampoArquivo({ name, regra, convite, preparar, aoMudar, multiple, required, disabled, className, id, ...props }: Props) {
  const campo = React.useRef<HTMLInputElement>(null);
  const [itens, setItens] = React.useState<Item[]>([]);
  const [aviso, setAviso] = React.useState<string | null>(null);
  const [arrastando, setArrastando] = React.useState(false);
  const proximo = React.useRef(1);

  const enviando = itens.some((i) => i.situacao === "enviando");
  const comErro = itens.some((i) => i.situacao === "erro");

  const enviar = async (item: Item) => {
    const mudar = (novo: Partial<Item>) => setItens((l) => l.map((i) => (i.id === item.id ? { ...i, ...novo } : i)));
    const arquivo = preparar ? await preparar(item.arquivo) : item.arquivo;
    const motivo = erroDoArquivo(arquivo, regra);
    if (motivo) return mudar({ situacao: "erro", motivo });
    const r = await enviarParaEntrada(arquivo, convite);
    if ("caminho" in r) return mudar({ arquivo, situacao: "pronto", caminho: r.caminho });
    if ("erro" in r) return mudar({ arquivo, situacao: "erro", motivo: r.erro, repetir: true });
    // sem envio direto: todos os arquivos deste campo vão juntos no formulário, se couberem
    setItens((l) => {
      const validos = l.filter((i) => i.situacao !== "erro").map((i) => (i.id === item.id ? { ...i, arquivo } : i));
      const cabe = validos.reduce((s, i) => s + i.arquivo.size, 0) <= LIMITE_NO_FORMULARIO;
      return l.map((i) => {
        const v = validos.find((x) => x.id === i.id);
        return v ? { ...v, caminho: undefined, situacao: cabe ? "junto" : "erro", motivo: cabe ? undefined : "Agora só consigo enviar até 4 MB. Diminua o arquivo ou tente mais tarde.", repetir: !cabe } : i;
      });
    });
  };

  const escolher = (lista: FileList | null) => {
    const arquivos = [...(lista ?? [])].slice(0, multiple ? undefined : 1);
    if (!arquivos.length) return;
    const novos = arquivos.map((arquivo): Item => {
      const motivo = preparar ? null : erroDoArquivo(arquivo, regra);
      return { id: proximo.current++, arquivo, situacao: motivo ? "erro" : "enviando", motivo: motivo ?? undefined };
    });
    const todos = multiple ? [...itens, ...novos] : novos;
    setAviso(null);
    setItens(todos);
    aoMudar?.(todos.filter((i) => i.situacao !== "erro").map((i) => i.arquivo));
    for (const i of novos) if (i.situacao === "enviando") void enviar(i);
  };

  const tirar = (item: Item) => {
    const restantes = itens.filter((i) => i.id !== item.id);
    setAviso(null);
    setItens(restantes);
    aoMudar?.(restantes.filter((i) => i.situacao !== "erro").map((i) => i.arquivo));
    campo.current?.focus();
  };

  const repetir = (item: Item) => {
    setItens((l) => l.map((i) => (i.id === item.id ? { ...i, situacao: "enviando", motivo: undefined } : i)));
    void enviar(item);
  };

  const segurar = React.useEffectEvent((e: SubmitEvent) => {
    if (!enviando && !comErro) return;
    e.preventDefault();
    e.stopPropagation(); // na captura: o React nem fica sabendo do envio
    setAviso(enviando ? "Espere o arquivo terminar de enviar." : "Tire o arquivo com problema ou escolha outro.");
    campo.current?.focus();
  });
  // arquivo escolhido antes de a página terminar de carregar: entra agora na lista
  const recolher = React.useEffectEvent(() => escolher(campo.current?.files ?? null));
  React.useEffect(() => {
    recolher();
    const form = campo.current?.form;
    if (!form) return;
    form.addEventListener("submit", segurar, true);
    return () => form.removeEventListener("submit", segurar, true);
  }, []);

  // o campo nativo leva só o que vai junto no formulário; o que já chegou à entrada vai como referência
  const juntos = itens.filter((i) => i.situacao === "junto");
  React.useEffect(() => {
    if (!campo.current) return;
    const dt = new DataTransfer();
    for (const i of itens) if (i.situacao === "junto") dt.items.add(i.arquivo);
    campo.current.files = dt.files;
  }, [itens]);

  return (
    <div className={cn("grid gap-2", className)}>
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setArrastando(true);
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => {
          e.preventDefault();
          setArrastando(false);
          if (!disabled) escolher(e.dataTransfer.files);
        }}
        className={cn(
          "flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg border border-dashed border-input px-3 py-2 text-sm transition-colors hover:bg-muted/50 has-focus-visible:border-ring has-focus-visible:ring-2 has-focus-visible:ring-ring/40 has-disabled:cursor-not-allowed has-disabled:opacity-50 has-aria-invalid:border-destructive",
          arrastando && "border-ring bg-muted",
        )}
      >
        <Upload className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0">
          <span className="font-medium">{itens.length && !multiple ? "Trocar o arquivo" : multiple ? "Escolher arquivos" : "Escolher arquivo"}</span>
          <span className="block text-xs text-muted-foreground">{resumoDaRegra(regra)}</span>
        </span>
        <input
          {...props}
          ref={campo}
          id={id}
          type="file"
          // sem JavaScript, ou quando o envio direto não está disponível, o arquivo vai pelo próprio campo
          name={itens.length && !juntos.length ? undefined : name}
          accept={aceitos(regra)}
          multiple={multiple}
          required={required && !itens.length}
          disabled={disabled}
          onChange={(e) => escolher(e.target.files)}
          className="sr-only"
        />
      </label>

      {itens.length > 0 && (
        <ul className="grid gap-1.5" aria-live="polite">
          {itens.map((i) => (
            <li key={i.id} className={cn("flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm", i.situacao === "erro" && "border-destructive/40")}>
              {i.situacao === "enviando" ? (
                <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden />
              ) : i.situacao === "erro" ? (
                <TriangleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
              ) : i.situacao === "pronto" ? (
                <CircleCheck className="size-4 shrink-0 text-emerald-600" aria-hidden />
              ) : (
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate" title={i.arquivo.name}>
                  {i.arquivo.name}
                </span>
                <span className={cn("block text-xs", i.situacao === "erro" ? "text-destructive" : "text-muted-foreground")}>
                  {i.situacao === "erro" ? i.motivo : i.situacao === "enviando" ? `Enviando ${tamanhoLegivel(i.arquivo.size)}…` : tamanhoLegivel(i.arquivo.size)}
                </span>
              </span>
              {i.situacao === "erro" && i.repetir && (
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Enviar ${i.arquivo.name} de novo`} onClick={() => repetir(i)}>
                  <RotateCw />
                </Button>
              )}
              <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Tirar ${i.arquivo.name}`} disabled={disabled} onClick={() => tirar(i)}>
                <X />
              </Button>
              {i.situacao === "pronto" && i.caminho && <input type="hidden" name={campoDaEntrada(name)} value={escreverReferencia({ caminho: i.caminho, nome: i.arquivo.name })} />}
            </li>
          ))}
        </ul>
      )}
      {aviso && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {aviso}
        </p>
      )}
    </div>
  );
}
