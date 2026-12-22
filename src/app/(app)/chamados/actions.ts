"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { registrarAuditoria } from "@/lib/auditoria";
import { conferirAnexos } from "@/lib/chamados/anexos";
import { SEM_PERMISSAO, sessaoPara, type Sessao } from "@/lib/auth/session";
import { abrirTicket, type NovoChamado } from "@/lib/chamados/abertura";
import { avisarEnvolvidos, avisarManutencao } from "@/lib/chamados/avisos-manutencao";
import { naoDeu } from "@/lib/chamados/erros";
import {
  papelAtende,
  PRIORIDADE_LABEL,
  STATUS_CHAMADO_LABEL,
  STATUS_ENCERRADOS,
  TRANSICOES,
  TRANSICOES_SOLICITANTE,
  type StatusChamado,
} from "@/lib/chamados/rotulos";
import { ehTipoChamado, tipoDoValor } from "@/lib/chamados/tipos";
import { listarAtendentes } from "@/lib/data/chamados";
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

async function anexarArquivo(supabase: Cliente, ticketId: string, autorId: string, arquivo: File) {
  const caminho = `chamados/${ticketId}/${crypto.randomUUID()}-${nomeSeguro(arquivo.name)}`;
  const { error: erroUpload } = await supabase.storage
    .from(BUCKET_DOCUMENTOS)
    .upload(caminho, await arquivo.arrayBuffer(), { contentType: arquivo.type, upsert: false });
  if (erroUpload) return `Falha no envio do anexo: ${erroUpload.message}`;
  const { error } = await supabase
    .from("ticket_attachments")
    .insert({ ticket_id: ticketId, nome: arquivo.name, storage_path: caminho, uploaded_by: autorId });
  if (error) {
    // sem código do banco a resposta se perdeu, e ele pode ter gravado: o arquivo fica
    if (error.code) await supabase.storage.from(BUCKET_DOCUMENTOS).remove([caminho]);
    return `Não foi possível registrar o anexo: ${error.message}`;
  }
  return null;
}

/** Envia os arquivos um a um. Devolve quantos foram e o primeiro erro (os que já foram ficam no chamado). */
async function anexarArquivos(supabase: Cliente, ticketId: string, autorId: string, arquivos: File[]) {
  for (const [i, arquivo] of arquivos.entries()) {
    const erro = await anexarArquivo(supabase, ticketId, autorId, arquivo);
    if (erro) return { enviados: i, erro };
  }
  return { enviados: arquivos.length, erro: null };
}

/** O chamado já tem arquivo? Na dúvida, sim: melhor a pessoa mandar o que faltou do que ver tudo repetido. */
async function temAnexos(supabase: Cliente, ticketId: string) {
  const { count, error } = await supabase.from("ticket_attachments").select("id", { count: "exact", head: true }).eq("ticket_id", ticketId);
  return !!error || count !== 0;
}

const CAMPOS_TICKET = "id, numero, titulo, solicitante, responsavel, categoria, prioridade, status, quem_atende:profiles!tickets_responsavel_fkey(nome)" as const;

/** O chamado; sem ele, `erro` é a frase para a pessoa (falha de leitura não é "não encontrado"). */
async function lerTicket(supabase: Cliente, id: string) {
  const naoAchou = "Chamado não encontrado.";
  if (!z.uuid().safeParse(id).success) return { t: null, erro: naoAchou };
  const { data, error } = await supabase.from("tickets").select(CAMPOS_TICKET).eq("id", id).maybeSingle();
  if (error) return { t: null, ...naoDeu("ler o chamado", error, "Não consegui abrir o chamado agora. Tente de novo.") };
  return { t: data, erro: naoAchou };
}

type TicketBase = { id: string; responsavel: string | null; categoria: string };

/** Telas que mostram números de chamados ou gastos. */
function atualizarTelas(ticketId: string, categoria: string) {
  revalidatePath(`/chamados/${ticketId}`);
  revalidatePath("/chamados");
  if (categoria === "manutencao") {
    revalidatePath("/manutencao");
    revalidatePath("/manutencao/gastos");
  }
}

const MUDOU = "Este chamado mudou enquanto a página estava aberta. Confira como ele está agora e tente de novo.";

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
  const manutencao = tipoDoValor(texto(fd, "tipo") ?? "")?.categoria === "manutencao";
  const r = esquemaAbertura.safeParse({
    titulo: texto(fd, "titulo"),
    descricao: texto(fd, "descricao"),
    tipo: texto(fd, "tipo"),
    // só a manutenção pergunta a urgência; nos outros setores o chamado nasce normal e quem atende muda
    prioridade: (manutencao && texto(fd, "prioridade")) || "normal",
    branch_id: texto(fd, "branch_id"),
    equipamento: texto(fd, "equipamento"),
    pedido: texto(fd, "pedido"),
  });
  const erros = r.success ? {} : errosDoZod(r.error);
  const arq = conferirAnexos(fd.getAll("arquivo"));
  if (arq.erro) erros.arquivo = arq.erro;
  if (!erros.branch_id && !texto(fd, "branch_id") && manutencao) erros.branch_id = "Escolha a loja que precisa do reparo.";
  if (!r.success || Object.keys(erros).length > 0) return { erro: "Confira os campos destacados.", erros };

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

  const criado = await abrirTicket(supabase, sessao, r.data.pedido, novo);
  if ("erro" in criado) return criado;
  // o mesmo formulário enviado de novo: os arquivos só vão se os da primeira vez não chegaram
  const jaForam = criado.repetido && (await temAnexos(supabase, criado.id));
  const anexos = jaForam ? { enviados: arq.arquivos.length, erro: null } : await anexarArquivos(supabase, criado.id, sessao.id, arq.arquivos);
  if (anexos.erro) console.error("[chamados]", anexos.erro);
  if (novo.categoria === "manutencao" && !criado.repetido) {
    // avisa a manutenção no sino (quem abriu não recebe o próprio aviso; falha não derruba a abertura)
    const { data: filial } = novo.branch_id ? await supabase.from("branches").select("codigo, nome").eq("id", novo.branch_id).maybeSingle() : { data: null };
    await avisarManutencao({
      autorId: sessao.id,
      titulo: `Novo chamado de manutenção #${criado.numero}: ${novo.titulo}`,
      detalhe: [`Aberto por ${sessao.nome}.`, filial ? `Loja: ${filial.codigo} ${filial.nome}` : null, `Prioridade: ${PRIORIDADE_LABEL[novo.prioridade]}`]
        .filter(Boolean)
        .join("\n"),
      href: `/chamados/${criado.id}`,
    });
  }
  atualizarTelas(criado.id, novo.categoria);
  // o chamado já existe: a página dele avisa quais arquivos faltaram, em vez de deixar a pessoa achar que foram
  redirect(`/chamados/${criado.id}?aberto=1${anexos.erro ? `&faltou=${arq.arquivos.length - anexos.enviados}` : ""}`);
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
  const arq = conferirAnexos(fd.getAll("arquivo"));
  if (arq.erro) return { erro: "Confira o anexo.", erros: { arquivo: arq.erro } };
  const nAnexos = arq.arquivos.length;
  if (!comentario && nAnexos === 0) return { erro: "Escreva um comentário ou anexe um arquivo.", erros: { comentario: "Obrigatório." } };
  if (comentario && comentario.length > 4000) return { erro: "Comentário muito longo.", erros: { comentario: "Máximo de 4000 caracteres." } };

  const supabase = await createClient();
  const { t, erro: semChamado } = await lerTicket(supabase, ticketId);
  if (!t) return { erro: semChamado };
  if (STATUS_ENCERRADOS.includes(t.status)) return { erro: `Este chamado já foi ${STATUS_CHAMADO_LABEL[t.status].toLowerCase()}. Copie o texto, reabra o chamado e envie de novo.` };

  // o anexo vai primeiro: é o que mais falha, e o texto continua na tela; se o comentário já estivesse gravado, reenviar o repetiria
  const anexos = await anexarArquivos(supabase, ticketId, sessao.id, arq.arquivos);
  if (anexos.erro) {
    if (anexos.enviados === 0) return { erro: anexos.erro };
    revalidatePath(`/chamados/${ticketId}`);
    return { erro: `Só ${anexos.enviados} de ${nAnexos} arquivos foram enviados. ${anexos.erro} Antes de tentar de novo, escolha só os que faltam (os enviados já aparecem na linha do tempo).` };
  }
  if (comentario) {
    const { error } = await supabase
      .from("ticket_comments")
      .insert({ ticket_id: ticketId, author_id: sessao.id, comentario });
    if (error) {
      if (nAnexos === 0) return { erro: `Não foi possível comentar: ${error.message}` };
      revalidatePath(`/chamados/${ticketId}`);
      return { erro: `${nAnexos === 1 ? "O anexo foi enviado" : "Os anexos foram enviados"}, mas o comentário não: ${error.message}. Tire ${nAnexos === 1 ? "o arquivo" : "os arquivos"} antes de tentar de novo.` };
    }
  }
  // Resposta do solicitante tira o chamado de "aguardando solicitante".
  if (t.status === "aguardando_usuario" && t.solicitante === sessao.id) {
    const { error } = await supabase.from("tickets").update({ status: "em_atendimento" }).eq("id", ticketId);
    if (!error) {
      await registrarHistorico(supabase, ticketId, sessao.id, "status", STATUS_CHAMADO_LABEL.aguardando_usuario, STATUS_CHAMADO_LABEL.em_atendimento);
    }
  }
  // sem responsável ainda: quem precisa saber é a equipe de manutenção
  await avisarEnvolvidos(
    t,
    {
      autorId: sessao.id,
      titulo: `${sessao.nome} ${comentario ? "comentou" : "enviou anexo"} no chamado #${t.numero}: ${t.titulo}`,
      detalhe: [comentario ? comentario.slice(0, 500) : null, nAnexos ? `${nAnexos} ${nAnexos === 1 ? "anexo" : "anexos"}` : null].filter(Boolean).join("\n"),
      severidade: "info",
    },
    !t.responsavel,
  );
  atualizarTelas(ticketId, t.categoria);
  return { ok: "Enviado." };
}

// ---------- assumir / atribuir ----------

type TicketLido = NonNullable<Awaited<ReturnType<typeof lerTicket>>["t"]>;

/**
 * Troca o responsável só se o chamado continua como foi lido (mesma situação e mesmo responsável): quem está com a página
 * desatualizada não toma o chamado do colega. Grava histórico, auditoria e avisa quem abriu e o novo responsável.
 */
async function trocarResponsavel(supabase: Cliente, sessao: Sessao, t: TicketLido, novo: { id: string; nome: string }): Promise<string | null> {
  const novoStatus: StatusChamado = t.status === "aberto" ? "em_analise" : t.status;
  const base = supabase.from("tickets").update({ responsavel: novo.id, status: novoStatus }).eq("id", t.id).eq("status", t.status);
  const { data: feitos, error } = await (t.responsavel ? base.eq("responsavel", t.responsavel) : base.is("responsavel", null)).select("id");
  if (error) return error.message;
  if (!feitos || feitos.length === 0) {
    revalidatePath(`/chamados/${t.id}`);
    return MUDOU;
  }
  await registrarHistorico(supabase, t.id, sessao.id, "responsavel", t.quem_atende?.nome ?? null, novo.nome);
  if (novoStatus !== t.status) {
    await registrarHistorico(supabase, t.id, sessao.id, "status", STATUS_CHAMADO_LABEL[t.status], STATUS_CHAMADO_LABEL[novoStatus]);
  }
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "editar",
    entidade: "tickets",
    registroId: t.id,
    anterior: { responsavel: t.quem_atende?.nome ?? null, status: t.status },
    novo: { responsavel: novo.nome, status: novoStatus },
  });
  await avisarEnvolvidos(
    { ...t, responsavel: novo.id },
    { autorId: sessao.id, titulo: `Chamado #${t.numero} agora está com ${novo.nome}: ${t.titulo}`, detalhe: `Quem definiu: ${sessao.nome}.`, severidade: "info" },
  );
  atualizarTelas(t.id, t.categoria);
  return null;
}

/** `visto`: o responsável que a página mostrava quando a pessoa clicou (vazio = ninguém). */
export async function assumirChamado(ticketId: string, visto: string | null, _prev: EstadoChamado, _fd: FormData): Promise<EstadoChamado> {
  void _fd;
  const sessao = await sessaoPara("/chamados");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const supabase = await createClient();
  const { t, erro: semChamado } = await lerTicket(supabase, ticketId);
  if (!t) return { erro: semChamado };
  if (!papelAtende(sessao.papel, t.categoria, sessao.equipeManutencao)) return { erro: "Você não atende esta categoria." };
  if (STATUS_ENCERRADOS.includes(t.status)) return { erro: `Este chamado já foi ${STATUS_CHAMADO_LABEL[t.status].toLowerCase()}.` };
  if (t.responsavel === sessao.id) return { ok: "Você já é o responsável." };
  if (t.responsavel !== visto) {
    revalidatePath(`/chamados/${ticketId}`);
    return { erro: t.responsavel ? `${t.quem_atende?.nome ?? "Outra pessoa"} já assumiu este chamado.` : MUDOU };
  }
  const erro = await trocarResponsavel(supabase, sessao, t, { id: sessao.id, nome: sessao.nome });
  return erro ? { erro: `Não foi possível assumir. ${erro}` } : { ok: "Você é o responsável." };
}

export async function atribuirChamado(ticketId: string, _prev: EstadoChamado, fd: FormData): Promise<EstadoChamado> {
  const sessao = await sessaoPara("/chamados");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const responsavel = texto(fd, "responsavel");
  if (!responsavel || !z.uuid().safeParse(responsavel).success) return { erro: "Escolha o responsável." };

  const supabase = await createClient();
  const { t, erro: semChamado } = await lerTicket(supabase, ticketId);
  if (!t) return { erro: semChamado };
  if (!podeAtender(sessao, t)) return { erro: "Você não atende esta categoria." };
  if (STATUS_ENCERRADOS.includes(t.status)) return { erro: `Este chamado já foi ${STATUS_CHAMADO_LABEL[t.status].toLowerCase()}.` };
  if (t.responsavel === responsavel) return { ok: `Já está com ${t.quem_atende?.nome ?? "essa pessoa"}.` };

  let atendentes: Awaited<ReturnType<typeof listarAtendentes>>;
  try {
    atendentes = await listarAtendentes(t.categoria);
  } catch (e) {
    return naoDeu("conferir o responsável", e, "Não consegui conferir essa pessoa agora. Tente de novo.");
  }
  const novo = atendentes.find((p) => p.id === responsavel);
  if (!novo) return { erro: "Essa pessoa não atende os chamados deste setor." };

  const erro = await trocarResponsavel(supabase, sessao, t, novo);
  return erro ? { erro: `Não foi possível atribuir. ${erro}` } : { ok: `Atribuído a ${novo.nome}.` };
}

/** Quem atende corrige a urgência escolhida na abertura (ela define o prazo da primeira resposta). */
export async function alterarPrioridade(ticketId: string, _prev: EstadoChamado, fd: FormData): Promise<EstadoChamado> {
  const sessao = await sessaoPara("/chamados");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const nova = z.enum(Constants.public.Enums.ticket_priority).safeParse(texto(fd, "prioridade"));
  if (!nova.success) return { erro: "Prioridade inválida." };
  const supabase = await createClient();
  const { t, erro: semChamado } = await lerTicket(supabase, ticketId);
  if (!t) return { erro: semChamado };
  if (!podeAtender(sessao, t)) return { erro: "Você não atende esta categoria." };
  if (STATUS_ENCERRADOS.includes(t.status)) return { erro: `Este chamado já foi ${STATUS_CHAMADO_LABEL[t.status].toLowerCase()}.` };
  if (t.prioridade === nova.data) return { ok: `A prioridade já é ${PRIORIDADE_LABEL[nova.data].toLowerCase()}.` };
  const { data: feitos, error } = await supabase.from("tickets").update({ prioridade: nova.data }).eq("id", ticketId).eq("prioridade", t.prioridade).select("id");
  if (error) return { erro: `Não foi possível alterar: ${error.message}` };
  if (!feitos || feitos.length === 0) return { erro: MUDOU };
  await registrarHistorico(supabase, ticketId, sessao.id, "prioridade", PRIORIDADE_LABEL[t.prioridade], PRIORIDADE_LABEL[nova.data]);
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "tickets", registroId: ticketId, anterior: { prioridade: t.prioridade }, novo: { prioridade: nova.data } });
  atualizarTelas(ticketId, t.categoria);
  return { ok: `Prioridade: ${PRIORIDADE_LABEL[nova.data].toLowerCase()}.` };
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
  if (comentario && comentario.length > 4000) return { erro: "Comentário muito longo.", erros: { comentario: "Máximo de 4000 caracteres." } };

  const supabase = await createClient();
  const { t, erro: semChamado } = await lerTicket(supabase, ticketId);
  if (!t) return { erro: semChamado };

  const atendente = podeAtender(sessao, t);
  const permitidas = atendente ? TRANSICOES[t.status] : t.solicitante === sessao.id ? TRANSICOES_SOLICITANTE[t.status] : [];
  if (!permitidas.includes(novo)) {
    return { erro: `Não é possível mudar de "${STATUS_CHAMADO_LABEL[t.status]}" para "${STATUS_CHAMADO_LABEL[novo]}".` };
  }

  if (novo === "resolvido" && t.categoria === "manutencao" && !comentario) {
    return { erro: "Conte o que foi feito para concluir.", erros: { comentario: "Escreva o que foi feito." } };
  }

  // na reabertura o prazo recomeça: o comentário entra antes, para não contar como a primeira resposta da nova rodada
  const comentar = async () =>
    comentario ? (await supabase.from("ticket_comments").insert({ ticket_id: ticketId, author_id: sessao.id, comentario })).error : null;
  const reabrindo = novo === "aberto";
  if (reabrindo) {
    const erro = await comentar();
    if (erro) return { erro: `Não foi possível reabrir: ${erro.message}` };
  }

  const patch = {
    status: novo,
    resolved_at: novo === "resolvido" ? new Date().toISOString() : novo === "aberto" ? null : undefined,
  };
  const { data: feitos, error } = await supabase.from("tickets").update(patch).eq("id", ticketId).eq("status", t.status).select("id");
  if (error) return { erro: `Não foi possível alterar: ${error.message}` };
  if (!feitos || feitos.length === 0) {
    revalidatePath(`/chamados/${ticketId}`);
    return { erro: MUDOU };
  }

  const erroComentario = reabrindo ? null : await comentar();
  await registrarHistorico(supabase, ticketId, sessao.id, "status", STATUS_CHAMADO_LABEL[t.status], STATUS_CHAMADO_LABEL[novo]);
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "editar",
    entidade: "tickets",
    registroId: ticketId,
    anterior: { status: t.status },
    novo: { status: novo },
  });
  // reaberto: quem atendia pode não estar mais nele, então a equipe de manutenção toda fica sabendo
  await avisarEnvolvidos(
    t,
    {
      autorId: sessao.id,
      titulo: novo === "aberto" ? `Chamado #${t.numero} foi reaberto: ${t.titulo}` : `Chamado #${t.numero} agora está "${STATUS_CHAMADO_LABEL[novo]}": ${t.titulo}`,
      detalhe: [`Quem mudou: ${sessao.nome}.`, comentario ? comentario.slice(0, 500) : null].filter(Boolean).join("\n"),
      severidade: novo === "aguardando_usuario" || novo === "aberto" ? "atencao" : "info",
    },
    novo === "aberto",
  );
  atualizarTelas(ticketId, t.categoria);
  if (erroComentario) return { erro: `A situação mudou para "${STATUS_CHAMADO_LABEL[novo]}", mas o comentário não foi gravado: ${erroComentario.message}. Copie o texto antes de fechar.` };
  return { ok: `Chamado ${STATUS_CHAMADO_LABEL[novo].toLowerCase()}.` };
}
