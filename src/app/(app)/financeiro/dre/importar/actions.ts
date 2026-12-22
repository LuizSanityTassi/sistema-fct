"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { importarDre, previaDre, type PreviaDre } from "@/lib/financeiro/dre-contabil-importar";
import { recadoDe } from "@/lib/financeiro/erros";
import { PAPEIS_LANCAR } from "@/lib/financeiro/permissoes";
import { createClient } from "@/lib/supabase/server";
import { ehMes } from "@/lib/validacao/datas";

export type ResultadoDre = { empresa: string; meses: string[]; filiais: number; valores: number; foraDaDre: string[] };
export type EstadoDre = { erro?: string; previa?: PreviaDre; resultado?: ResultadoDre; nomeArquivo?: string };

const TAMANHO_MAXIMO = 4 * 1024 * 1024; // a Vercel aceita até 4,5 MB por envio; a planilha tem ~300 KB

async function lerEnvio(fd: FormData) {
  const arquivo = fd.get("arquivo");
  if (!(arquivo instanceof File) || !arquivo.size) return { erro: "Escolha a planilha (.xlsx)." } as const;
  if (!/\.xlsx?$/i.test(arquivo.name)) return { erro: "Envie a planilha do Excel (.xlsx)." } as const;
  if (arquivo.size > TAMANHO_MAXIMO) return { erro: "Planilha acima de 4 MB." } as const;
  return { buf: Buffer.from(await arquivo.arrayBuffer()), nome: arquivo.name } as const;
}

/** Passo 1: lê a planilha e mostra o que vai entrar (filiais, meses, conferência com o lucro da planilha). Não grava. */
export async function conferirPlanilhaDre(_prev: EstadoDre, fd: FormData): Promise<EstadoDre> {
  const sessao = await sessaoPara("/financeiro/dre", PAPEIS_LANCAR);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const envio = await lerEnvio(fd);
  if ("erro" in envio) return { erro: envio.erro };
  try {
    const previa = await previaDre(await createClient(), envio.buf);
    return { previa, nomeArquivo: envio.nome };
  } catch (e) {
    return { erro: recadoDe(e, "conferir a planilha da DRE", "Não consegui conferir a planilha. Veja se é o arquivo do contador e tente de novo.") };
  }
}

/**
 * Passo 2: grava. modo "mes" (padrão da aba Importar novo mês) = só o mês escolhido; modo "todos" = todos os meses do
 * arquivo. Os meses gravados substituem os mesmos meses já importados daquela empresa.
 */
export async function importarPlanilhaDre(_prev: EstadoDre, fd: FormData): Promise<EstadoDre> {
  const sessao = await sessaoPara("/financeiro/dre", PAPEIS_LANCAR);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const envio = await lerEnvio(fd);
  if ("erro" in envio) return { erro: envio.erro };
  const todos = fd.get("modo") === "todos";
  const mes = typeof fd.get("mes") === "string" ? String(fd.get("mes")) : "";
  if (!todos && !ehMes(mes)) return { erro: "Escolha o mês a importar." };
  const supabase = await createClient();
  try {
    const r = await importarDre(supabase, envio.buf, envio.nome, todos ? undefined : [mes]);
    await registrarAuditoria(supabase, { userId: sessao.id, acao: "importar", entidade: "dre_contabil", registroId: r.id, novo: { arquivo: envio.nome, empresa: r.empresa, meses: r.meses, filiais: r.filiais, valores: r.valores, fora_da_dre: r.foraDaDre, modo: todos ? "todos os meses" : "novo mês" } });
    revalidatePath("/financeiro/dre");
    return { resultado: { empresa: r.empresa, meses: r.meses, filiais: r.filiais, valores: r.valores, foraDaDre: r.foraDaDre } };
  } catch (e) {
    return { erro: recadoDe(e, "importar a planilha da DRE", "Não consegui importar a planilha. Nada mudou na DRE; tente de novo.") };
  }
}
