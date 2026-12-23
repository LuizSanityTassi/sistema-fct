import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { receberArquivo } from "@/lib/arquivos/receber";
import { DOCUMENTO, erroDoArquivo } from "@/lib/arquivos/regras";
import { mensagemDoErro } from "@/lib/data/consulta";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";
import { BUCKET_DOCUMENTOS } from "./arquivos";

type Cliente = SupabaseClient<Database>;

/** Documento do campo "arquivo", já conferido (PDF ou foto, até 20 MB). `erro` é a frase para mostrar no campo. */
export async function lerDocumento(fd: FormData, { obrigatorio }: { obrigatorio: boolean }) {
  const { arquivo, erro, descartar } = await receberArquivo(fd, "arquivo");
  const problema = erro ?? (arquivo ? erroDoArquivo(arquivo, DOCUMENTO) : obrigatorio ? "Escolha um arquivo." : null);
  return { arquivo: problema ? null : arquivo, erro: problema ?? undefined, descartar };
}

/** Guarda no bucket privado, com a permissão de quem está enviando. Falso se não deu (o motivo fica no log). */
export async function guardarDocumento(supabase: Cliente, caminho: string, arquivo: File) {
  const { error } = await supabase.storage.from(BUCKET_DOCUMENTOS).upload(caminho, await arquivo.arrayBuffer(), { contentType: arquivo.type, upsert: false });
  if (error) console.error("[rh] guardar o arquivo:", mensagemDoErro(error));
  return !error;
}

/** A gravação falhou sem código do banco: a resposta se perdeu e ela pode ter entrado. Aí o arquivo não pode ser apagado. */
export const SEM_CONFIRMACAO = "Não consegui confirmar se foi gravado. Atualize a página e confira antes de enviar de novo.";

/** Apaga um arquivo que ficou sem registro. É o servidor que apaga: o gerente pode enviar um assinado, mas não excluir. */
export async function apagarDocumento(supabase: Cliente, caminho: string) {
  const { error } = await (createAdminClient() ?? supabase).storage.from(BUCKET_DOCUMENTOS).remove([caminho]);
  if (error) console.error("[rh] apagar o arquivo sem registro:", mensagemDoErro(error));
}
