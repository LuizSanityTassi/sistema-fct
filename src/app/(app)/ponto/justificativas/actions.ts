"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSessao } from "@/lib/auth/session";
import { lerData, lerUuid, meuFuncionario } from "@/lib/data/ponto";
import { hojeLocal, somarDias } from "@/lib/ponto/calculo";
import { mensagemBanco, recusaDoBanco, texto, type EstadoPonto } from "@/lib/ponto/form";
import { DIAS_MAX_JUSTIFICATIVA, MOTIVOS_JUSTIFICATIVA } from "@/lib/ponto/justificativas";
import { BUCKET_DOCUMENTOS, nomeSeguro, validarArquivo } from "@/lib/rh/arquivos";
import { createClient } from "@/lib/supabase/server";

/** O colaborador justifica o próprio ponto (falta, atraso, saída antes), com comprovante opcional. O gestor decide. */
export async function enviarJustificativa(_prev: EstadoPonto, fd: FormData): Promise<EstadoPonto> {
  const sessao = await getSessao();
  const eu = await meuFuncionario();
  if (!eu) return { erro: "Seu usuário não está ligado a um funcionário. Peça ao RH para fazer a ligação." };
  if (lerUuid(texto(fd, "employee_id")) !== eu.id) return { erro: "Você só pode justificar o seu próprio ponto." };

  const hoje = hojeLocal();
  const inicio = lerData(texto(fd, "inicio"));
  const fim = lerData(texto(fd, "fim")) ?? inicio;
  const motivoTipo = texto(fd, "motivo_tipo");
  const motivo = texto(fd, "motivo") ?? "";
  const erros: Record<string, string> = {};
  if (!inicio) erros.inicio = "Informe o dia.";
  else if (inicio > somarDias(hoje, 30)) erros.inicio = "Só dá para justificar com até 30 dias de antecedência.";
  if (inicio && fim && fim < inicio) erros.fim = "O último dia não pode ser antes do primeiro.";
  else if (inicio && fim && fim > somarDias(inicio, DIAS_MAX_JUSTIFICATIVA - 1)) erros.fim = `No máximo ${DIAS_MAX_JUSTIFICATIVA} dias por justificativa.`;
  if (!motivoTipo || !(MOTIVOS_JUSTIFICATIVA as readonly string[]).includes(motivoTipo)) erros.motivo_tipo = "Escolha o motivo.";
  if (motivo.length < 3) erros.motivo = "Explique o que aconteceu (mínimo 3 letras).";
  if (motivo.length > 500) erros.motivo = "Máximo de 500 caracteres.";
  const arq = validarArquivo(fd.get("anexo"), false);
  if (arq.erro) erros.anexo = arq.erro;
  if (Object.keys(erros).length) return { erro: "Confira os campos destacados.", erros };

  const supabase = await createClient();
  // nada de justificativa repetida para o mesmo período (pendente ou já aceita)
  const { data: existentes } = await supabase
    .from("ponto_justificativas")
    .select("id")
    .eq("employee_id", eu.id)
    .in("status", ["pendente", "aprovado"])
    .lte("inicio", fim!)
    .gte("fim", inicio!)
    .limit(1);
  if (existentes?.length) return { erro: "Já existe uma justificativa pendente ou aceita nesse período. Cancele a anterior se precisar mandar de novo." };

  let caminho: string | null = null;
  if (arq.arquivo) {
    caminho = `ponto-justificativas/${eu.id}/${crypto.randomUUID()}-${nomeSeguro(arq.arquivo.name)}`;
    const { error: erroUpload } = await supabase.storage
      .from(BUCKET_DOCUMENTOS)
      .upload(caminho, await arq.arquivo.arrayBuffer(), { contentType: arq.arquivo.type, upsert: false });
    if (erroUpload) return { erro: `Não foi possível enviar o comprovante (${erroUpload.message}).` };
  }

  const { error } = await supabase.from("ponto_justificativas").insert({
    employee_id: eu.id,
    branch_id: eu.branch_id,
    inicio: inicio!,
    fim: fim!,
    motivo_tipo: motivoTipo!,
    motivo,
    anexo_path: caminho,
    anexo_nome: arq.arquivo ? arq.arquivo.name.slice(0, 200) : null,
    solicitado_por: sessao.id,
  });
  if (error) {
    // sem código do banco a resposta se perdeu, e ele pode ter gravado: o arquivo fica
    if (caminho && error.code) await supabase.storage.from(BUCKET_DOCUMENTOS).remove([caminho]);
    return { erro: mensagemBanco(error, "Não foi possível enviar a justificativa.") };
  }
  revalidatePath("/ponto", "layout");
  redirect("/ponto/justificativas?aba=minhas&ok=enviada");
}

const MENSAGEM_DECISAO: Record<string, string> = {
  abonar: "Justificativa abonada: o período virou ausência abonada e não conta débito.",
  registrar: "Justificativa aceita sem abonar: fica registrada, o débito continua.",
  recusar: "Justificativa recusada.",
};

/** Abonar, aceitar sem abonar ou recusar (gestor da filial, RH, admin). Mês fechado: só o admin, com motivo. */
export async function decidirJustificativa(_prev: EstadoPonto, fd: FormData): Promise<EstadoPonto> {
  const id = lerUuid(texto(fd, "id"));
  const decisao = texto(fd, "decisao");
  const resposta = texto(fd, "resposta") ?? null;
  const motivoFechado = texto(fd, "motivo_fechado") ?? null;
  if (!id) return { erro: "Justificativa inválida." };
  if (decisao !== "abonar" && decisao !== "registrar" && decisao !== "recusar") return { erro: "Escolha a decisão." };
  if (decisao === "recusar" && !resposta) return { erro: "Para recusar, escreva o motivo para o colaborador." };
  const [sessao, supabase] = await Promise.all([getSessao(), createClient()]);
  const { error } = await supabase.rpc("ponto_decidir_justificativa", { p_id: id, p_decisao: decisao, p_resposta: resposta, p_motivo_fechado: motivoFechado });
  if (error) return recusaDoBanco(error, "Não foi possível decidir.", sessao.papel === "admin");
  revalidatePath("/ponto", "layout");
  return { ok: MENSAGEM_DECISAO[decisao] };
}

export async function cancelarJustificativa(fd: FormData) {
  const id = lerUuid(texto(fd, "id"));
  if (!id) return;
  const supabase = await createClient();
  await supabase.rpc("ponto_cancelar_justificativa", { p_id: id });
  revalidatePath("/ponto", "layout");
}
