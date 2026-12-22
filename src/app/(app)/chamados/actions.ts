"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { receberArquivo } from "@/lib/arquivos/receber";
import { DOCUMENTO, erroDoArquivo } from "@/lib/arquivos/regras";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara, type Sessao } from "@/lib/auth/session";
import { abrirTicket, chamadoDoPedido, type NovoChamado } from "@/lib/chamados/abertura";
import { avisarManutencao } from "@/lib/chamados/avisos-manutencao";
import { naoDeu } from "@/lib/chamados/erros";
import {
  papelAtende,
  STATUS_CHAMADO_LABEL,
  TRANSICOES,
  TRANSICOES_SOLICITANTE,
  type StatusChamado,
} from "@/lib/chamados/rotulos";
import { ehTipoChamado, tipoDoValor } from "@/lib/chamados/tipos";
import { obterAtendente } from "@/lib/data/chamados";
import { equipamentoParaChamado, equipamentosParaChamado } from "@/lib/data/ti";
import { BUCKET_DOCUMENTOS, nomeSeguro } from "@/lib/rh/arquivos";
import { createClient } from "@/lib/supabase/server";
import { Constants } from "@/lib/supabase/types";

export type EstadoChamado = {
  erro?: string;
  erros?: Record<string, string>;
  ok?: string;
};

type Cliente = Awaited<ReturnType<typeof createClient>>;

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

async function registrarHistorico(
  supabase: Cliente,
  ticketId: string,
  autorId: string,
  acao: string,
  de?: string | null,
  para?: string | null,
) {
  const { error } = await supabase
    .from("ticket_history")
    .insert({ ticket_id: ticketId, author_id: autorId, acao, de: de ?? null, para: para ?? null });
  if (error) console.error("[chamados] histórico:", error.message);
}

/** Anexo do formulário (opcional), já conferido. `erro` é a frase para o campo. */
async function lerAnexo(fd: FormData) {
  const { arquivo, erro, descartar } = await receberArquivo(fd, "arquivo");
  return { arquivo, erro: erro ?? (arquivo && erroDoArquivo(arquivo, DOCUMENTO)) ?? undefined, sumiu: !!erro, descartar };
}

/** Guarda o arquivo no chamado. Falso se não deu (o motivo fica no log). */
async function anexarArquivo(supabase: Cliente, ticketId: string, autorId: string, arquivo: File) {
  const caminho = `chamados/${ticketId}/${crypto.randomUUID()}-${nomeSeguro(arquivo.name)}`;
  const { error: erroUpload } = await supabase.storage
    .from(BUCKET_DOCUMENTOS)
    .upload(caminho, await arquivo.arrayBuffer(), { contentType: arquivo.type, upsert: false });
  if (erroUpload) {
    console.error("[chamados] enviar o anexo:", erroUpload.message);
    return false;
  }
  const { error } = await supabase
    .from("ticket_attachments")
    .insert({ ticket_id: ticketId, nome: arquivo.name, storage_path: caminho, uploaded_by: autorId });
  if (error) {
    console.error("[chamados] registrar o anexo:", error.message);
    await supabase.storage.from(BUCKET_DOCUMENTOS).remove([caminho]);
    return false;
  }
  return true;
}

const NAO_LI = "Não consegui abrir o chamado agora. Tente de novo.";

type TicketBase = { id: string; solicitante: string | null; responsavel: string | null; categoria: string; status: StatusChamado };

function podeAtender(sessao: Sessao, t: TicketBase) {
  return t.responsavel === sessao.id || papelAtende(sessao.papel, t.categoria as never, sessao.equipeManutencao);
}

// ---------- abrir ----------

const esquemaAbertura = z.object({
  titulo: z.string({ error: "Informe um título." }).trim().min(5, "Mínimo de 5 caracteres.").max(120, "Máximo de 120 caracteres."),
  descricao: z.string().trim().max(4000, "Máximo de 4000 caracteres.").optional(),
  tipo: z.string({ error: "Escolha o tipo do chamado." }).refine(ehTipoChamado, "Escolha o tipo do chamado."),
  prioridade: z.enum(Constants.public.Enums.ticket_priority, { error: "Prioridade inválida." }),
  branch_id: z.uuid({ error: "Unidade inválida." }).optional(),
  equipamento: z.uuid({ error: "Escolha o equipamento na lista." }).optional(),
  // código que a tela gerou para este formulário: reenviar não abre outro chamado
  pedido: z.uuid().optional().catch(undefined),
});

export async function abrirChamado(_prev: EstadoChamado, fd: FormData): Promise<EstadoChamado> {
  const sessao = await sessaoPara("/chamados");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const r = esquemaAbertura.safeParse({
    titulo: texto(fd, "titulo"),
    descricao: texto(fd, "descricao"),
    tipo: texto(fd, "tipo"),
    prioridade: texto(fd, "prioridade") ?? "normal",
    branch_id: texto(fd, "branch_id"),
    equipamento: texto(fd, "equipamento"),
    pedido: texto(fd, "pedido"),
  });
  const anexo = await lerAnexo(fd);
  if (!r.success) return { erro: "Confira os campos destacados.", erros: { ...errosDoZod(r.error), ...(anexo.erro ? { arquivo: anexo.erro } : {}) } };

  const supabase = await createClient();
  const novo: NovoChamado = {
    titulo: r.data.titulo,
    descricao: r.data.descricao ?? null,
    // o tipo decide o setor (categoria), que decide quem atende e quem vê
    categoria: tipoDoValor(r.data.tipo)!.categoria,
    subcategoria: r.data.tipo,
    prioridade: r.data.prioridade,
    branch_id: r.data.branch_id ?? sessao.branchId ?? null,
  };
  if (anexo.erro) {
    // o arquivo sai da entrada quando o chamado abre: não achar pode ser só o mesmo formulário enviado de novo
    const aberto = anexo.sumiu && r.data.pedido ? await chamadoDoPedido(supabase, sessao, r.data.pedido, novo).catch(() => null) : null;
    if (aberto) redirect(`/chamados/${aberto.id}?aberto=1`);
    return { erro: "Confira os campos destacados.", erros: { arquivo: anexo.erro } };
  }
  // o histórico do equipamento é lido pela TI: assunto do RH não entra nele
  if (r.data.equipamento && novo.categoria !== "rh") {
    try {
      const equipamento = await equipamentoParaChamado(r.data.equipamento);
      if (!equipamento || equipamento.branch_id !== novo.branch_id)
        return { erro: "Confira os campos destacados.", erros: { equipamento: "Este equipamento não é da unidade escolhida. Escolha outro ou deixe em branco." } };
      novo.asset_id = equipamento.id;
    } catch (e) {
      return naoDeu("conferir o equipamento", e, "Não consegui conferir o equipamento agora. Tente de novo ou deixe o campo em branco.");
    }
  }

  const aberto = await abrirTicket(supabase, sessao, r.data.pedido, novo);
  if ("erro" in aberto) return aberto;
  const anexou = !anexo.arquivo || (await anexarArquivo(supabase, aberto.id, sessao.id, anexo.arquivo));
  if (anexou) await anexo.descartar();
  if (novo.categoria === "manutencao" && !aberto.repetido) {
    // avisa a manutenção no sino (quem abriu não recebe o próprio aviso; falha não derruba a abertura)
    const { data: filial } = novo.branch_id ? await supabase.from("branches").select("codigo, nome").eq("id", novo.branch_id).maybeSingle() : { data: null };
    await avisarManutencao({
      autorId: sessao.id,
      titulo: `Novo chamado de manutenção #${aberto.numero}: ${novo.titulo}`,
      detalhe: [`Aberto por ${sessao.nome}.`, filial ? `Loja: ${filial.codigo} ${filial.nome}` : null, `Prioridade: ${novo.prioridade}`]
        .filter(Boolean)
        .join("\n"),
      href: `/chamados/${aberto.id}`,
    });
  }
  revalidatePath("/chamados");
  redirect(`/chamados/${aberto.id}?aberto=1${anexou ? "" : "&anexo=falhou"}`);
}

/** Equipamentos da unidade, para o campo do formulário quando a pessoa troca a unidade. null = não deu para carregar. */
export async function equipamentosDaUnidade(unidade: string) {
  if (!(await sessaoPara("/chamados")) || !z.uuid().safeParse(unidade).success) return null;
  try {
    return await equipamentosParaChamado(unidade);
  } catch (e) {
    naoDeu("listar os equipamentos da unidade", e, "");
    return null;
  }
}

// ---------- comentar ----------

export async function comentarChamado(ticketId: string, _prev: EstadoChamado, fd: FormData): Promise<EstadoChamado> {
  const sessao = await sessaoPara("/chamados");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const comentario = texto(fd, "comentario");
  const anexo = await lerAnexo(fd);
  if (anexo.erro) return { erro: "Confira o anexo.", erros: { arquivo: anexo.erro } };
  if (!comentario && !anexo.arquivo) return { erro: "Escreva um comentário ou anexe um arquivo.", erros: { comentario: "Obrigatório." } };
  if (comentario && comentario.length > 4000) return { erro: "Comentário muito longo.", erros: { comentario: "Máximo de 4000 caracteres." } };

  const supabase = await createClient();
  const { data: t, error: erroLeitura } = await supabase
    .from("tickets")
    .select("id, solicitante, responsavel, categoria, status")
    .eq("id", ticketId)
    .maybeSingle();
  if (erroLeitura) return naoDeu("ler o chamado", erroLeitura, NAO_LI);
  if (!t) return { erro: "Chamado não encontrado." };

  // o arquivo vai primeiro: se ele falhar, nada foi gravado e a pessoa só envia de novo, sem repetir o comentário
  if (anexo.arquivo) {
    if (!(await anexarArquivo(supabase, ticketId, sessao.id, anexo.arquivo))) return { erro: "Não foi possível anexar o arquivo, e o comentário não foi enviado. Tente de novo." };
    await anexo.descartar();
  }
  if (comentario) {
    const { error } = await supabase
      .from("ticket_comments")
      .insert({ ticket_id: ticketId, author_id: sessao.id, comentario });
    if (error) {
      revalidatePath(`/chamados/${ticketId}`);
      return naoDeu("comentar", error, anexo.arquivo ? "O arquivo entrou no chamado, mas o comentário não foi gravado. Tire o arquivo daqui e envie só o texto de novo." : "Não foi possível enviar o comentário. Tente de novo.");
    }
  }
  // Resposta do solicitante tira o chamado de "aguardando solicitante".
  if (t.status === "aguardando_usuario" && t.solicitante === sessao.id) {
    const { error } = await supabase.from("tickets").update({ status: "em_atendimento" }).eq("id", ticketId);
    if (!error) {
      await registrarHistorico(supabase, ticketId, sessao.id, "status", STATUS_CHAMADO_LABEL.aguardando_usuario, STATUS_CHAMADO_LABEL.em_atendimento);
    }
  }
  revalidatePath(`/chamados/${ticketId}`);
  revalidatePath("/chamados");
  return { ok: "Enviado." };
}

// ---------- assumir / atribuir ----------

export async function assumirChamado(fd: FormData): Promise<EstadoChamado> {
  const sessao = await sessaoPara("/chamados");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const id = texto(fd, "id") ?? "";
  const supabase = await createClient();
  const { data: t, error: erroLeitura } = await supabase
    .from("tickets")
    .select("id, solicitante, responsavel, categoria, status, quem_atende:profiles!tickets_responsavel_fkey(nome)")
    .eq("id", id)
    .maybeSingle();
  if (erroLeitura) return naoDeu("ler o chamado", erroLeitura, NAO_LI);
  if (!t) return { erro: "Chamado não encontrado." };
  if (!papelAtende(sessao.papel, t.categoria, sessao.equipeManutencao)) return { erro: "Você não atende este setor." };

  const novoStatus: StatusChamado = t.status === "aberto" ? "em_analise" : t.status;
  const { data: feitos, error } = await supabase.from("tickets").update({ responsavel: sessao.id, status: novoStatus }).eq("id", id).select("id");
  if (error) return naoDeu("assumir", error, "Não foi possível assumir o chamado. Tente de novo.");
  // alterar o que a pessoa não pode não dá erro no banco: só volta sem nenhuma linha
  if (!feitos.length) return { erro: SEM_PERMISSAO };
  await registrarHistorico(supabase, id, sessao.id, "responsavel", t.quem_atende?.nome ?? null, sessao.nome);
  if (novoStatus !== t.status) {
    await registrarHistorico(supabase, id, sessao.id, "status", STATUS_CHAMADO_LABEL[t.status], STATUS_CHAMADO_LABEL[novoStatus]);
  }
  revalidatePath(`/chamados/${id}`);
  revalidatePath("/chamados");
  return { ok: "O chamado agora é seu." };
}

export async function atribuirChamado(ticketId: string, _prev: EstadoChamado, fd: FormData): Promise<EstadoChamado> {
  const sessao = await sessaoPara("/chamados");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const responsavel = texto(fd, "responsavel");
  if (!responsavel || !z.uuid().safeParse(responsavel).success) return { erro: "Escolha o responsável." };

  const supabase = await createClient();
  const { data: t, error: erroLeitura } = await supabase
    .from("tickets")
    .select("id, solicitante, responsavel, categoria, status, quem_atende:profiles!tickets_responsavel_fkey(nome)")
    .eq("id", ticketId)
    .maybeSingle();
  if (erroLeitura) return naoDeu("ler o chamado", erroLeitura, NAO_LI);
  if (!t) return { erro: "Chamado não encontrado." };
  if (!podeAtender(sessao, t)) return { erro: "Você não atende esta categoria." };

  let novo: Awaited<ReturnType<typeof obterAtendente>>;
  try {
    novo = await obterAtendente(responsavel);
  } catch (e) {
    return naoDeu("conferir o responsável", e, "Não consegui conferir essa pessoa agora. Tente de novo.");
  }
  if (!novo) return { erro: "Essa pessoa não atende chamados ou está com o acesso desativado. Escolha outra." };

  const novoStatus: StatusChamado = t.status === "aberto" ? "em_analise" : t.status;
  const { data: feitos, error } = await supabase.from("tickets").update({ responsavel: novo.id, status: novoStatus }).eq("id", ticketId).select("id");
  if (error) return naoDeu("atribuir", error, "Não foi possível atribuir o chamado. Tente de novo.");
  if (!feitos.length) return { erro: SEM_PERMISSAO };
  await registrarHistorico(supabase, ticketId, sessao.id, "responsavel", t.quem_atende?.nome ?? null, novo.nome);
  if (novoStatus !== t.status) {
    await registrarHistorico(supabase, ticketId, sessao.id, "status", STATUS_CHAMADO_LABEL[t.status], STATUS_CHAMADO_LABEL[novoStatus]);
  }
  revalidatePath(`/chamados/${ticketId}`);
  revalidatePath("/chamados");
  return { ok: `Atribuído a ${novo.nome}.` };
}

// ---------- status ----------

export async function alterarStatusChamado(ticketId: string, _prev: EstadoChamado, fd: FormData): Promise<EstadoChamado> {
  const sessao = await sessaoPara("/chamados");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const status = texto(fd, "status");
  const comentario = texto(fd, "comentario");
  const parse = z.enum(Constants.public.Enums.ticket_status).safeParse(status);
  if (!parse.success) return { erro: "Situação inválida." };
  const novo = parse.data;

  const supabase = await createClient();
  const { data: t, error: erroLeitura } = await supabase
    .from("tickets")
    .select("id, solicitante, responsavel, categoria, status")
    .eq("id", ticketId)
    .maybeSingle();
  if (erroLeitura) return naoDeu("ler o chamado", erroLeitura, NAO_LI);
  if (!t) return { erro: "Chamado não encontrado." };

  const atendente = podeAtender(sessao, t);
  const permitidas = atendente ? TRANSICOES[t.status] : t.solicitante === sessao.id ? TRANSICOES_SOLICITANTE[t.status] : [];
  if (!permitidas.includes(novo)) {
    return { erro: `Não é possível mudar de "${STATUS_CHAMADO_LABEL[t.status]}" para "${STATUS_CHAMADO_LABEL[novo]}".` };
  }

  const patch = {
    status: novo,
    resolved_at: novo === "resolvido" ? new Date().toISOString() : novo === "aberto" ? null : undefined,
  };
  // o comentário vai antes: se ele falhar, a situação não muda e a pessoa só confirma de novo
  if (comentario) {
    const { error } = await supabase.from("ticket_comments").insert({ ticket_id: ticketId, author_id: sessao.id, comentario });
    if (error) return naoDeu("comentar na mudança de situação", error, "Não foi possível gravar o comentário, e a situação não mudou. Tente de novo.");
  }
  const { data: feitos, error } = await supabase.from("tickets").update(patch).eq("id", ticketId).select("id");
  if (error || !feitos.length) {
    if (comentario) revalidatePath(`/chamados/${ticketId}`);
    const jaComentou = comentario ? " O comentário já foi gravado: apague o texto daqui antes de confirmar de novo." : "";
    if (error) return naoDeu("mudar a situação", error, comentario ? `A situação não mudou.${jaComentou}` : "Não foi possível mudar a situação do chamado. Tente de novo.");
    return { erro: `${SEM_PERMISSAO}${jaComentou}` };
  }
  await registrarHistorico(supabase, ticketId, sessao.id, "status", STATUS_CHAMADO_LABEL[t.status], STATUS_CHAMADO_LABEL[novo]);
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "editar",
    entidade: "tickets",
    registroId: ticketId,
    anterior: { status: t.status },
    novo: { status: novo },
  });
  revalidatePath(`/chamados/${ticketId}`);
  revalidatePath("/chamados");
  return { ok: `Chamado ${STATUS_CHAMADO_LABEL[novo].toLowerCase()}.` };
}
