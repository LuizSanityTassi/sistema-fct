"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { receberArquivos } from "@/lib/arquivos/receber";
import { erroDoArquivo } from "@/lib/arquivos/regras";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { BANCO_ANTERIOR } from "@/lib/financeiro/arquivos";
import { Recado, recadoDe } from "@/lib/financeiro/erros";
import { executarMigracao, lerLegado, planejarMigracao, type Legado, type Plano, type ResultadoMigracao, type Seeds } from "@/lib/financeiro/migracao-legado";
import { SO_ADMIN } from "@/lib/financeiro/permissoes";
import { createClient } from "@/lib/supabase/server";

export type EstadoMigracao = { erro?: string; plano?: Plano; resultado?: ResultadoMigracao; arquivos?: string[] };

async function lerArquivos(fd: FormData): Promise<{ legado: Legado; seeds: Seeds; nomes: string[]; descartar: () => Promise<void> }> {
  const { arquivos, erro, descartar } = await receberArquivos(fd, "arquivos");
  if (erro) throw new Recado(erro);
  const db = arquivos.find((f) => /\.db$|\.sqlite3?$/i.test(f.name));
  if (!db) throw new Recado("Envie o arquivo fluxo-caixa.db (banco do sistema anterior).");
  for (const f of arquivos) {
    const problema = erroDoArquivo(f, BANCO_ANTERIOR);
    if (problema) throw new Recado(`${f.name}: ${problema}`);
  }
  const seeds: Seeds = {};
  for (const f of arquivos) {
    if (!/\.json$/i.test(f.name)) continue;
    try {
      const j = JSON.parse(await f.text()) as Seeds;
      if (j.cat2cls) seeds.cat2cls = j.cat2cls;
      if (j.cat2fin) seeds.cat2fin = j.cat2fin;
      if (j.familias && j.cat2cls) seeds.familias = j.familias; // só o seed da DRE tem famílias com sinal
    } catch {
      throw new Recado(`Não consegui ler ${f.name}: o arquivo não está no formato JSON.`);
    }
  }
  const legado = await lerLegado(Buffer.from(await db.arrayBuffer()));
  return { legado, seeds, nomes: arquivos.map((a) => a.name), descartar };
}

/** Etapa "analisar" mostra o plano; "executar" grava (os arquivos vêm de novo). Só administrador. */
export async function migrarLegado(_prev: EstadoMigracao, fd: FormData): Promise<EstadoMigracao> {
  const sessao = await sessaoPara("/financeiro/migrar", SO_ADMIN);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const etapa = fd.get("etapa") === "executar" ? "executar" : "analisar";
  let lidos: Awaited<ReturnType<typeof lerArquivos>>;
  try {
    lidos = await lerArquivos(fd);
  } catch (e) {
    return { erro: recadoDe(e, "ler o banco do sistema anterior", "Não foi possível ler os arquivos. Veja se o fluxo-caixa.db é o banco do sistema anterior e tente de novo.") };
  }
  const supabase = await createClient();
  try {
    if (etapa === "analisar") {
      const plano = await planejarMigracao(supabase, lidos.legado, lidos.seeds);
      return { plano, arquivos: lidos.nomes };
    }
    const resultado = await executarMigracao(supabase, sessao.id, lidos.legado, lidos.seeds);
    await lidos.descartar();
    revalidatePath("/financeiro");
    revalidatePath("/financeiro/lancamentos");
    revalidatePath("/financeiro/categorias");
    revalidatePath("/filiais");
    redirect(`/financeiro/migrar?ok=1&inseridos=${resultado.inseridos}&ja=${resultado.jaExistiam}&unidades=${resultado.unidadesCriadas.length}&categorias=${resultado.categorias}`);
  } catch (e) {
    unstable_rethrow(e); // o redirect() do sucesso passa por aqui
    const padrao = etapa === "analisar" ? "Não foi possível montar a prévia. Nada foi gravado; tente de novo." : "A migração não terminou. Pode rodar de novo com os mesmos arquivos: lançamento que já entrou não duplica.";
    return { erro: recadoDe(e, "migrar o sistema anterior", padrao), arquivos: lidos.nomes };
  }
}
