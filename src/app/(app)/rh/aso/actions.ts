"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ResultadoAcao } from "@/components/layout/confirmar-acao";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO } from "@/lib/auth/session";
import { mensagemDoErro } from "@/lib/data/consulta";
import { sessaoDoRh } from "@/lib/rh/acesso";
import { caminhoArquivo } from "@/lib/rh/arquivos";
import { apagarDocumento, guardarDocumento, lerDocumento, SEM_CONFIRMACAO } from "@/lib/rh/guardar-arquivo";
import { createClient } from "@/lib/supabase/server";
import { Constants } from "@/lib/supabase/types";
import type { EstadoArquivo } from "../documentos/actions";

function texto(fd: FormData, nome: string) {
  const v = fd.get(nome);
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

function errosDoZod(e: z.ZodError) {
  const { fieldErrors } = z.flattenError(e);
  const erros: Record<string, string> = {};
  for (const [campo, mensagens] of Object.entries(fieldErrors)) {
    const primeira = (mensagens as string[] | undefined)?.[0];
    if (primeira) erros[campo] = primeira;
  }
  return erros;
}

const esquemaAso = z
  .object({
    tipo: z.enum(Constants.public.Enums.aso_type, { error: "Escolha o tipo de exame." }),
    data_realizacao: z.iso.date({ error: "Informe a data do exame." }),
    data_validade: z.iso.date({ error: "Data inválida." }).optional(),
    observacoes: z.string().trim().max(500, "Máximo de 500 caracteres.").optional(),
  })
  .refine((v) => !v.data_validade || v.data_validade >= v.data_realizacao, {
    error: "A validade não pode ser anterior ao exame.",
    path: ["data_validade"],
  });

/** Registra um ASO (com laudo opcional). Só admin/RH. */
export async function salvarAso(employeeId: string, _prev: EstadoArquivo, fd: FormData): Promise<EstadoArquivo> {
  const sessao = await sessaoDoRh("/rh/aso");
  if (!sessao) return { erro: SEM_PERMISSAO };

  const r = esquemaAso.safeParse({
    tipo: texto(fd, "tipo"),
    data_realizacao: texto(fd, "data_realizacao"),
    data_validade: texto(fd, "data_validade"),
    observacoes: texto(fd, "observacoes"),
  });
  const erros = r.success ? {} : errosDoZod(r.error);
  const laudo = await lerDocumento(fd, { obrigatorio: false });
  if (laudo.erro) erros.arquivo = laudo.erro;
  if (!r.success || laudo.erro) return { erro: "Confira os campos destacados.", erros };

  const supabase = await createClient();
  const caminho = laudo.arquivo && caminhoArquivo(employeeId, laudo.arquivo.name, "aso");
  if (laudo.arquivo && caminho && !(await guardarDocumento(supabase, caminho, laudo.arquivo))) {
    return { erro: "Não foi possível guardar o laudo, e o ASO não foi registrado. Tente de novo." };
  }

  const registro = {
    employee_id: employeeId,
    tipo: r.data.tipo,
    data_realizacao: r.data.data_realizacao,
    data_validade: r.data.data_validade ?? null,
    observacoes: r.data.observacoes ?? null,
    storage_path: caminho,
  };
  const { data: criado, error } = await supabase.from("employee_aso").insert(registro).select("id").single();
  if (error) {
    console.error("[rh/aso] registrar:", mensagemDoErro(error));
    if (!error.code) return { erro: SEM_CONFIRMACAO };
    if (caminho) await apagarDocumento(supabase, caminho);
    return { erro: "Não foi possível registrar o ASO. Tente de novo." };
  }
  await laudo.descartar();

  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "criar",
    entidade: "employee_aso",
    registroId: criado.id,
    novo: { employee_id: employeeId, tipo: registro.tipo, data_realizacao: registro.data_realizacao, data_validade: registro.data_validade, laudo: !!caminho },
  });
  revalidatePath(`/rh/funcionarios/${employeeId}`);
  revalidatePath("/rh/aso");
  return { ok: "ASO registrado." };
}

/** Exclusão lógica do ASO. Só admin/RH. */
export async function removerAso(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoDoRh("/rh/aso");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const id = String(fd.get("id") ?? "");
  const supabase = await createClient();
  const { data: aso, error: erroLeitura } = await supabase
    .from("employee_aso")
    .select("id, employee_id, tipo, data_realizacao")
    .eq("id", id)
    .maybeSingle();
  if (erroLeitura) {
    console.error("[rh/aso] ler:", mensagemDoErro(erroLeitura));
    return { erro: "Não foi possível consultar o ASO agora. Tente de novo." };
  }
  if (!aso) return { erro: "Esse ASO não existe mais. Atualize a página." };
  const { data: removido, error } = await supabase.from("employee_aso").update({ ativo: false }).eq("id", id).select("id");
  if (error) console.error("[rh/aso] remover:", mensagemDoErro(error));
  if (error || !removido.length) return { erro: "Não foi possível remover o ASO. Nada foi alterado. Tente de novo." };
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "inativar",
    entidade: "employee_aso",
    registroId: id,
    anterior: { tipo: aso.tipo, data_realizacao: aso.data_realizacao, ativo: true },
    novo: { ativo: false },
  });
  revalidatePath(`/rh/funcionarios/${aso.employee_id}`);
  revalidatePath("/rh/aso");
}
