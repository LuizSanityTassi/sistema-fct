// Regras dos arquivos enviados ao portal. Módulo puro: a tela confere antes de enviar e o servidor confere de novo.

const MB = 1024 * 1024;

export type RegraArquivo = {
  /** Extensões aceitas, com ponto e em minúsculas. */
  extensoes: readonly string[];
  /** Tipos aceitos. Sem a lista vale só a extensão: Windows sem Excel manda planilha com tipo vazio. */
  tipos?: readonly string[];
  /** Tamanho máximo em bytes. */
  maximo: number;
};

/** Documento ou foto (documentos, ASO, holerite, alvará, anexo de chamado, comprovante). */
export const DOCUMENTO = {
  extensoes: [".pdf", ".jpg", ".jpeg", ".png", ".webp"],
  tipos: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
  maximo: 20 * MB,
} as const satisfies RegraArquivo;

export const PLANILHA = { extensoes: [".xlsx", ".xls"], maximo: 20 * MB } as const satisfies RegraArquivo;
/** Planilha que também pode vir em texto (exportação de outro sistema). */
export const PLANILHA_OU_TEXTO = { extensoes: [".xlsx", ".xls", ".csv", ".txt"], maximo: 20 * MB } as const satisfies RegraArquivo;

const extensaoDe = (nome: string) => /\.[a-z0-9]+$/i.exec(nome.trim())?.[0].toLowerCase() ?? "";

/** Texto do atributo `accept` do campo. */
export const aceitos = (r: RegraArquivo) => [...r.extensoes, ...(r.tipos ?? [])].join(",");

const lista = new Intl.ListFormat("pt-BR", { type: "disjunction" });

/** "PDF, JPG, PNG ou WEBP, até 20 MB": a dica do campo. */
export function resumoDaRegra(r: RegraArquivo) {
  const nomes = r.extensoes.map((e) => e.slice(1).toUpperCase()).filter((e) => e !== "JPEG");
  return `${lista.format(nomes)}, até ${Math.round(r.maximo / MB)} MB`;
}

/** Erro do arquivo escolhido, ou null se pode enviar. */
export function erroDoArquivo(arquivo: { name: string; size: number; type: string }, r: RegraArquivo): string | null {
  if (!arquivo.size) return "O arquivo está vazio.";
  // com tipo conhecido vale o tipo; sem ele (acontece no Windows), a extensão
  const aceito = r.tipos && arquivo.type ? r.tipos.includes(arquivo.type) : r.extensoes.includes(extensaoDe(arquivo.name));
  if (!aceito) return `Formato não aceito. Envie ${resumoDaRegra(r).replace(/, até .*$/, "")}.`;
  if (arquivo.size > r.maximo) return `O arquivo tem ${tamanhoLegivel(arquivo.size)} e o limite é ${Math.round(r.maximo / MB)} MB.`;
  return null;
}

export function tamanhoLegivel(bytes: number | null | undefined) {
  if (!bytes) return "";
  return bytes >= MB ? `${(bytes / MB).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
