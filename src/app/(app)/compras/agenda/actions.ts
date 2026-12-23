"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { registrarAuditoria } from "@/lib/auditoria";
import { getSessao } from "@/lib/auth/session";
import { ehAcaoAgenda, situacaoDaAgenda } from "@/lib/compras/agenda";
import { podeEscreverCompras } from "@/lib/compras/permissao";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { lerNumero } from "@/lib/validacao/numeros";
import { createClient } from "@/lib/supabase/server";
import { ehData } from "@/lib/validacao/datas";

export type EstadoAgenda = { erro?: string; ok?: string; erros?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const texto = (fd: FormData, k: string, max = 300) => String(fd.get(k) ?? "").trim().slice(0, max);
const inteiro = (fd: FormData, k: string, min: number, max: number, padrao: number) => {
  const v = String(fd.get(k) ?? "").trim();
  if (v === "") return padrao;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const revalidar = (id?: string) => {
  revalidatePath("/compras/agenda");
  if (id) revalidatePath(`/compras/agenda/${id}`);
};

/** Cria ou altera uma agenda. Um fabricante fica numa agenda ativa só (nada de pedido em dobro). */
export async function salvarAgenda(_prev: EstadoAgenda, fd: FormData): Promise<EstadoAgenda> {
  const sessao = await getSessao();
  if (!(await podeEscreverCompras(sessao.papel))) return { erro: "Só o Compras e o administrador mexem na agenda." };
  const id = texto(fd, "id", 40);
  if (id && !UUID.test(id)) return { erro: "Agenda inválida." };

  const erros: Record<string, string> = {};
  const nome = texto(fd, "nome", 120);
  if (!nome) erros.nome = "Dê um nome (ex.: o fabricante ou o grupo).";
  const fabricantes = [...new Set(fd.getAll("fabricantes").map((f) => String(f).trim()).filter(Boolean))].slice(0, 30);
  if (!fabricantes.length) erros.fabricantes = "Escolha ao menos um fabricante do Click.";
  const dias = [...new Set(fd.getAll("dias_semana").map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (!dias.length) erros.dias_semana = "Marque ao menos um dia de compra.";
  const aCada = inteiro(fd, "a_cada_semanas", 1, 8, 1);
  if (aCada === null) erros.a_cada_semanas = "De 1 a 8 semanas.";
  const entrega = inteiro(fd, "entrega_dias", 0, 60, 2);
  if (entrega === null) erros.entrega_dias = "De 0 a 60 dias.";
  const seguranca = inteiro(fd, "seguranca_dias", 0, 60, 3);
  if (seguranca === null) erros.seguranca_dias = "De 0 a 60 dias.";
  const minTxt = texto(fd, "pedido_minimo", 20);
  const minimo = minTxt ? lerNumero(minTxt) : 0;
  if (minimo === null || !Number.isFinite(minimo) || minimo < 0) erros.pedido_minimo = "Valor inválido.";
  const inicio = texto(fd, "inicio", 10) || hojeNoBrasil();
  if (!ehData(inicio)) erros.inicio = "Data inválida.";
  if (Object.keys(erros).length) return { erro: "Confira os campos marcados.", erros };

  const supabase = await createClient();
  // o mesmo fabricante em outra agenda ativa = pedido sugerido em dobro
  const { data: outras } = await supabase.from("cmp_agenda").select("id, nome, fabricantes").eq("ativo", true).overlaps("fabricantes", fabricantes);
  const conflito = (outras ?? []).find((o) => o.id !== id);
  const ativo = fd.get("ativo") !== "0";
  if (conflito && ativo) {
    const repetidos = conflito.fabricantes.filter((f) => fabricantes.includes(f));
    return { erro: `${repetidos.join(", ")} já está na agenda "${conflito.nome}". Tire de lá ou daqui: cada fabricante fica numa agenda só.`, erros: { fabricantes: "Fabricante repetido em outra agenda." } };
  }
  const linha = {
    nome,
    fabricantes,
    dias_semana: dias,
    a_cada_semanas: aCada!,
    entrega_dias: entrega!,
    seguranca_dias: seguranca!,
    pedido_minimo: Math.round(minimo! * 100) / 100,
    comprador: texto(fd, "comprador", 80),
    observacao: texto(fd, "observacao", 500),
    ativo,
    inicio,
  };

  if (id) {
    const { data: antes } = await supabase.from("cmp_agenda").select("*").eq("id", id).maybeSingle();
    if (!antes) return { erro: "Agenda não encontrada." };
    const { error } = await supabase.from("cmp_agenda").update({ ...linha, atualizado_em: new Date().toISOString() }).eq("id", id);
    if (error) return { erro: error.code === "23505" ? "Já existe uma agenda com esse nome." : `Não consegui salvar: ${error.message}` };
    await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "cmp_agenda", registroId: id, anterior: antes, novo: linha });
    revalidar(id);
    redirect(`/compras/agenda/${id}`);
  }
  const { data: nova, error } = await supabase.from("cmp_agenda").insert({ ...linha, criado_por: sessao.id }).select("id").single();
  if (error || !nova) return { erro: error?.code === "23505" ? "Já existe uma agenda com esse nome." : `Não consegui criar: ${error?.message ?? "erro"}` };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "cmp_agenda", registroId: nova.id, novo: linha });
  revalidar();
  redirect(`/compras/agenda/${nova.id}`);
}

/** Lança comprei, pulei ou adiei. O mesmo lançamento no mesmo dia não entra duas vezes. */
export async function lancarNaAgenda(_prev: EstadoAgenda, fd: FormData): Promise<EstadoAgenda> {
  const sessao = await getSessao();
  if (!(await podeEscreverCompras(sessao.papel))) return { erro: "Só o Compras e o administrador lançam na agenda." };
  const id = texto(fd, "agenda_id", 40);
  if (!UUID.test(id)) return { erro: "Agenda inválida." };
  const acao = texto(fd, "acao", 10);
  if (!ehAcaoAgenda(acao)) return { erro: "Escolha comprei, pulei ou adiei." };
  const hoje = hojeNoBrasil();
  const supabase = await createClient();
  const [{ data: agenda }, { data: regs }] = await Promise.all([
    supabase.from("cmp_agenda").select("*").eq("id", id).maybeSingle(),
    supabase.from("cmp_agenda_registros").select("acao, data, nova_data, criado_em").eq("agenda_id", id).order("criado_em", { ascending: false }).limit(500),
  ]);
  if (!agenda) return { erro: "Agenda não encontrada." };
  const calc = situacaoDaAgenda(agenda, regs ?? [], hoje);

  let data = texto(fd, "data", 10) || hoje;
  let novaData: string | null = null;
  let valor: number | null = null;
  if (acao === "adiei") {
    // adiar é mudar a data da compra prevista
    data = calc.proxima;
    novaData = texto(fd, "nova_data", 10);
    if (!ehData(novaData)) return { erro: "Informe para quando adiou.", erros: { nova_data: "Data obrigatória." } };
    if (novaData <= hoje || novaData <= data) return { erro: "A nova data tem que ser depois de hoje e da data prevista.", erros: { nova_data: "Depois de hoje." } };
  } else {
    if (!ehData(data)) return { erro: "Data inválida.", erros: { data: "Data inválida." } };
    if (data > hoje) return { erro: "Não dá para lançar compra no futuro.", erros: { data: "No máximo hoje." } };
    if (acao === "comprei") {
      const v = texto(fd, "valor", 20);
      if (v) {
        valor = lerNumero(v);
        if (valor === null || !Number.isFinite(valor) || valor < 0) return { erro: "Valor inválido.", erros: { valor: "Valor inválido." } };
        valor = Math.round(valor * 100) / 100;
      }
    }
  }
  if ((regs ?? []).some((r) => r.acao === acao && r.data === data && (acao !== "adiei" || r.nova_data === novaData)))
    return { erro: `Já tem "${acao}" lançado em ${data.split("-").reverse().join("/")} nessa agenda.` };

  const linha = { agenda_id: id, acao, data, nova_data: novaData, valor, observacao: texto(fd, "observacao", 300), user_id: sessao.id, user_nome: sessao.nome };
  const { data: novo, error } = await supabase.from("cmp_agenda_registros").insert(linha).select("id").single();
  if (error) return { erro: `Não consegui lançar: ${error.message}` };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "cmp_agenda_registros", registroId: novo?.id ?? null, novo: linha });
  revalidar(id);
  const br = (d: string) => d.split("-").reverse().join("/");
  return { ok: acao === "adiei" ? `Adiada para ${br(novaData!)}.` : acao === "comprei" ? `Compra de ${br(data)} lançada.` : `Compra de ${br(data)} pulada.` };
}

/** Apaga um lançamento errado (fica na auditoria). */
export async function apagarLancamento(fd: FormData) {
  const sessao = await getSessao();
  if (!(await podeEscreverCompras(sessao.papel))) return;
  const id = texto(fd, "id", 40);
  if (!UUID.test(id)) return;
  const supabase = await createClient();
  const { data: antes } = await supabase.from("cmp_agenda_registros").select("*").eq("id", id).maybeSingle();
  if (!antes) return;
  const { error } = await supabase.from("cmp_agenda_registros").delete().eq("id", id);
  if (error) return;
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "excluir", entidade: "cmp_agenda_registros", registroId: id, anterior: antes });
  revalidar(antes.agenda_id);
}
