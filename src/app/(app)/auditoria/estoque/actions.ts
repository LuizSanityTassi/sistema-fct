"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ProdutoBase } from "@/lib/estoque/motor";
import type { Validacao } from "@/lib/estoque/importar";
import { mensagemBanco } from "@/lib/ponto/form";
import type { Json } from "@/lib/supabase/types";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type NovaAuditoriaEstoque = {
  branchId: string;
  setor: string;
  modo: "cega" | "assistida";
  arquivo: string;
  hash: string;
  temEstoque: boolean;
  temSetor: boolean;
  validacao: Validacao;
  produtos: ProdutoBase[];
  estoque: Record<string, number | null>;
};

/** Cria a auditoria com a base da Trier já validada no navegador. Quem pode (quem audita a loja) o banco confere. */
export async function criarAuditoriaEstoque(d: NovaAuditoriaEstoque): Promise<{ erro?: string; id?: string }> {
  if (!UUID.test(d.branchId)) return { erro: "Escolha a filial." };
  if (!Array.isArray(d.produtos) || !d.produtos.length) return { erro: "A base de produtos veio vazia." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("aud_estoque_criar", {
    p_branch: d.branchId,
    p_setor: d.setor,
    p_modo: d.modo === "assistida" ? "assistida" : "cega",
    p_arquivo: d.arquivo,
    p_hash: d.hash,
    p_tem_estoque: !!d.temEstoque,
    p_tem_setor: !!d.temSetor,
    p_validacao: d.validacao as unknown as Json,
    p_produtos: d.produtos as unknown as Json,
    p_estoque: d.estoque as unknown as Json,
  });
  if (error) return { erro: mensagemBanco(error, "Não foi possível criar a auditoria.") };
  revalidatePath("/auditoria/estoque");
  return { id: (data as { id: string }).id };
}

export type EstadoEntrar = { erro?: string };

/** Entrar com o código de 6 letras (ou pelo link/QR Code): vira participante e abre a contagem. */
export async function entrarAuditoriaEstoque(_prev: EstadoEntrar, fd: FormData): Promise<EstadoEntrar> {
  const codigo = String(fd.get("codigo") ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (codigo.length !== 6) return { erro: "O código tem 6 letras e números." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("aud_estoque_entrar", { p_codigo: codigo });
  if (error || !data) return { erro: mensagemBanco(error, "Auditoria não encontrada. Confira o código.") };
  redirect(`/auditoria/estoque/contagem/${data}`);
}

/** Cancelar (quem audita a loja, com motivo). Nada é apagado. */
export async function cancelarAuditoriaEstoque(fd: FormData) {
  const id = String(fd.get("id") ?? "");
  const motivo = String(fd.get("motivo") ?? "").trim();
  if (!UUID.test(id)) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("aud_estoque_cancelar", { p_id: id, p_motivo: motivo });
  if (error) throw new Error(mensagemBanco(error, "Não foi possível cancelar."));
  revalidatePath("/auditoria/estoque");
}
