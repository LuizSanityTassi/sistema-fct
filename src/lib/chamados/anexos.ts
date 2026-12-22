// Anexos dos chamados. O arquivo passa pelo servidor da Vercel, que recusa envio acima de 4,5 MB no total:
// a foto é reduzida no navegador antes de subir (~300 a 600 KB cada) e o limite que a tela mostra é o que de fato passa.
import { validarArquivo } from "@/lib/rh/arquivos";

export const MAX_ANEXOS = 5;
/** Soma dos arquivos de um envio (a sobra até 4,5 MB é do texto e do formulário). */
export const LIMITE_ENVIO = 4 * 1024 * 1024;
export const DICA_ANEXOS = `Fotos ou PDF · até ${MAX_ANEXOS} arquivos, 4 MB no total (foto grande é reduzida sozinha)`;

/** Confere os arquivos do campo "arquivo". Devolve a lista ou a mensagem de erro. Serve no navegador e no servidor. */
export function conferirAnexos(valores: unknown[]): { arquivos: File[]; erro?: string } {
  const arquivos: File[] = [];
  for (const v of valores) {
    const r = validarArquivo(v, false);
    if (r.erro) return { arquivos: [], erro: r.erro };
    if (r.arquivo) arquivos.push(r.arquivo);
  }
  if (arquivos.length > MAX_ANEXOS) return { arquivos: [], erro: `Envie até ${MAX_ANEXOS} arquivos por vez.` };
  const total = arquivos.reduce((s, a) => s + a.size, 0);
  if (total > LIMITE_ENVIO) {
    const mb = (total / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
    return { arquivos: [], erro: `Os arquivos somam ${mb} MB e o limite é 4 MB. Envie menos arquivos ou um PDF menor.` };
  }
  return { arquivos };
}

export const ehImagem = (nome: string) => /\.(jpe?g|png|webp)$/i.test(nome);
