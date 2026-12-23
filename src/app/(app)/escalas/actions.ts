"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ResultadoAcao } from "@/components/form/usar-acao";
import { diferencas, registrarAuditoria } from "@/lib/auditoria";
import { getSessao } from "@/lib/auth/session";
import { FUNCAO_NAO_EXISTE } from "@/lib/data/consulta";
import { filiaisDaEscala, filialDaEscala, simulacao, type Simulacao } from "@/lib/data/escalas";
import { REGIMES, ROTULO_GRUPO, ajustarTurno, ajustarVariosDias, ehFuncao, ehRegime, type Regime, competenciaDoFim, erroPeriodoLivre, temSemanaCompleta, grupoDoDia, type ModoAjuste, rotuloData, rotuloPeriodo, ehSituacao, erroFolgas, gerarOpcoes, horaValida, limiteSemanal, minutos, reanalisar, semanasForaDo5x2, type AjusteTurno, type ConfigSimulacao, type Funcao } from "@/lib/escalas/motor";
import { diasPorExtenso } from "@/lib/escalas/resumo";
import { podeAcessar } from "@/lib/nav";
import { createClient } from "@/lib/supabase/server";
import type { Database, Json } from "@/lib/supabase/types";
import { ehData } from "@/lib/validacao/datas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROTA = "/escalas";

export type EstadoEscala = { erro?: string; erros?: Record<string, string>; ok?: string };

const texto = (fd: FormData, nome: string) => {
  const v = fd.get(nome);
  return typeof v === "string" ? v.trim() : "";
};
const semPermissao = (msg: string) => /row-level security|42501/i.test(msg);
const msgBanco = (msg: string) => (semPermissao(msg) ? "Você não tem acesso a essa filial." : msg.replace(/^.*?ERROR:\s*/, ""));

async function sessaoComAcesso() {
  const sessao = await getSessao();
  if (!podeAcessar(sessao.papel, ROTA, sessao.telasExtras, sessao.bloqueios)) throw new Error("Sem acesso às escalas.");
  return sessao;
}

/** Volta para a tela da opção (só caminhos do simulador). */
function voltaDe(fd: FormData, lote: string) {
  const v = texto(fd, "volta");
  return v.startsWith(`${ROTA}/simulacao/`) && !v.includes("//") ? v : `${ROTA}/simulacao/${lote}`;
}
const comMsg = (url: string, chave: "ok" | "erro", msg: string) => {
  const u = new URL(url, "http://x");
  u.searchParams.delete("ok");
  u.searchParams.delete("erro");
  u.searchParams.set(chave, msg.slice(0, 300));
  return `${u.pathname}${u.search}`;
};

/** Cargo do RH → função na escala. */
function funcaoDoCargo(cargo: string | null | undefined): Funcao {
  const c = (cargo ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
  if (c.includes("gerente") && c.includes("farmaceut")) return "gerente_farmaceutico";
  if (c.includes("farmaceut")) return "farmaceutico";
  if (c.includes("gerente")) return "gerente";
  if (c.includes("lider")) return "lider_loja";
  if (c.includes("estoqu")) return "estoquista";
  if (c.includes("caixa") || c.includes("operador")) return "caixa";
  if (c.includes("motorista") || c.includes("entregador") || c.includes("motoboy")) return "motorista";
  if (c.includes("auditor")) return "auditor";
  if (c.includes("servicos gerais") || c.includes("limpeza") || c.includes("zelador")) return "servicos_gerais";
  if (c.includes("atendente") || c.includes("balconista") || c.includes("vendedor") || c.includes("perfumista")) return "atendente";
  return "outros";
}

// ---------------------------------------------------------------------------------------------------------------
// Filial
// ---------------------------------------------------------------------------------------------------------------

function lerFaixa(fd: FormData, prefixo: string, rotulo: string, erros: Record<string, string>, obrigatoria = false) {
  const abre = texto(fd, `${prefixo}_abre`);
  const fecha = texto(fd, `${prefixo}_fecha`);
  if (!abre && !fecha) {
    if (obrigatoria) erros[prefixo] = `Informe o horário de ${rotulo}.`;
    return { abre: null, fecha: null };
  }
  if (!horaValida(abre) || !horaValida(fecha)) {
    erros[prefixo] = `${rotulo}: informe abertura e fechamento (HH:MM).`;
    return { abre: null, fecha: null };
  }
  if (minutos(fecha) <= minutos(abre)) erros[prefixo] = `${rotulo}: o fechamento precisa ser depois da abertura.`;
  return { abre, fecha };
}

/** Horário de funcionamento, mínimo de farmacêuticos e dias de folga da filial. */
export async function salvarFilialEscala(_prev: EstadoEscala, fd: FormData): Promise<EstadoEscala> {
  const sessao = await sessaoComAcesso();
  const branch_id = texto(fd, "branch_id");
  if (!UUID.test(branch_id)) return { erro: "Filial inválida." };
  const erros: Record<string, string> = {};
  const semana = lerFaixa(fd, "semana", "segunda a sexta", erros, true);
  const sabado = lerFaixa(fd, "sabado", "sábado", erros);
  const domingo = lerFaixa(fd, "domingo", "domingo", erros);
  const min = Number(texto(fd, "min_farmaceuticos"));
  if (!Number.isInteger(min) || min < 0 || min > 9) erros.min_farmaceuticos = "De 0 a 9 farmacêuticos.";
  const folgas = [...new Set(fd.getAll("folgas").map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  if (!folgas.length) erros.folgas = "Marque pelo menos um dia para as folgas.";
  if (Object.keys(erros).length) return { erro: "Confira os campos destacados.", erros };
  const atual = await filialDaEscala(branch_id);
  if (!atual) return { erro: "Filial não está na escala." };
  const cfg = {
    ...atual.config,
    horarios: {
      ...atual.config.horarios,
      seg: { abre: semana.abre!, fecha: semana.fecha! },
      ter: { abre: semana.abre!, fecha: semana.fecha! },
      qua: { abre: semana.abre!, fecha: semana.fecha! },
      qui: { abre: semana.abre!, fecha: semana.fecha! },
      sex: { abre: semana.abre!, fecha: semana.fecha! },
      sab: sabado.abre ? { abre: sabado.abre, fecha: sabado.fecha! } : null,
      dom: domingo.abre ? { abre: domingo.abre, fecha: domingo.fecha! } : null,
    },
  };
  const erroDias = erroFolgas(cfg, folgas);
  if (erroDias) return { erro: erroDias, erros: { folgas: erroDias } };

  const supabase = await createClient();
  const novo = {
    semana_abre: semana.abre,
    semana_fecha: semana.fecha,
    sabado_abre: sabado.abre,
    sabado_fecha: sabado.fecha,
    domingo_abre: domingo.abre,
    domingo_fecha: domingo.fecha,
    min_farmaceuticos: min,
    acordo_jornada_estendida: fd.get("acordo") === "on",
    folgas_permitidas: folgas,
    origem: "Ajustado no portal",
  };
  const { error } = await supabase.from("esc_filiais").update(novo).eq("branch_id", branch_id);
  if (error) return { erro: msgBanco(error.message) };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "esc_filiais", registroId: branch_id, novo });
  revalidatePath(ROTA, "layout");
  return { ok: "Funcionamento da filial salvo." };
}

/** Coloca uma filial na escala e já traz a equipe do cadastro do RH (ativos, afastados e de férias). */
export async function incluirFilialEscala(_prev: EstadoEscala, fd: FormData): Promise<EstadoEscala> {
  const sessao = await sessaoComAcesso();
  const branch_id = texto(fd, "branch_id");
  if (!UUID.test(branch_id)) return { erro: "Escolha a filial." };
  const supabase = await createClient();
  const { error } = await supabase.from("esc_filiais").insert({ branch_id, origem: "Incluída no portal" });
  if (error) return { erro: /duplicate key/i.test(error.message) ? "Essa filial já está na escala." : msgBanco(error.message) };
  // a escala segue a filial do PONTO (vazia = a da folha)
  const { data: rh } = await supabase.from("employees").select("id, nome, cargo, status").eq("ponto_filial_id", branch_id).in("status", ["ativo", "afastado", "ferias"]).order("nome");
  if (rh?.length) {
    await supabase.from("esc_colaboradores").insert(
      rh.map((e, i) => ({
        branch_id,
        employee_id: e.id,
        nome: e.nome,
        funcao: funcaoDoCargo(e.cargo),
        cargo_origem: e.cargo,
        situacao: e.status === "ativo" ? "ativo" : "afastado",
        origem: "rh",
        ordem: i + 1,
      })),
    );
  }
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "esc_filiais", registroId: branch_id, novo: { branch_id, equipe_do_rh: rh?.length ?? 0 } });
  revalidatePath(ROTA, "layout");
  redirect(`${ROTA}/filial/${branch_id}?incluida=1`);
}

// ---------------------------------------------------------------------------------------------------------------
// Equipe
// ---------------------------------------------------------------------------------------------------------------

/** Inclui ou edita uma pessoa da equipe da escala. */
export async function salvarColaborador(_prev: EstadoEscala, fd: FormData): Promise<EstadoEscala> {
  const sessao = await sessaoComAcesso();
  const id = texto(fd, "id");
  const branch_id = texto(fd, "branch_id");
  if (!UUID.test(branch_id) || (id && !UUID.test(id))) return { erro: "Dados inválidos." };
  const erros: Record<string, string> = {};
  const nome = texto(fd, "nome").replace(/\s+/g, " ").slice(0, 120);
  if (nome.length < 2) erros.nome = "Informe o nome.";
  const funcao = texto(fd, "funcao");
  if (!ehFuncao(funcao)) erros.funcao = "Escolha a função.";
  const situacao = texto(fd, "situacao");
  if (!ehSituacao(situacao)) erros.situacao = "Escolha a situação.";
  const horasTxt = texto(fd, "horas_dia").replace(",", ".");
  const horas_dia = horasTxt ? Number(horasTxt) : null;
  if (horas_dia !== null && (!Number.isFinite(horas_dia) || horas_dia < 1 || horas_dia > 12)) erros.horas_dia = "Entre 1 e 12 horas (vazio = jornada ÷ 5).";
  const intervalo_min = Number(texto(fd, "intervalo_min") || 60);
  if (!Number.isInteger(intervalo_min) || intervalo_min < 0 || intervalo_min > 240) erros.intervalo_min = "De 0 a 240 minutos.";
  const regime = texto(fd, "regime") || "5x2";
  if (!ehRegime(regime)) erros.regime = "Escolha o regime.";
  const employee = texto(fd, "employee_id");
  if (employee && !UUID.test(employee)) erros.employee_id = "Ficha inválida.";
  // afastamento com datas: fora da escala só nesses dias; volta sozinho no dia seguinte ao fim
  const afastado_de = situacao === "afastado" && ehData(texto(fd, "afastado_de")) ? texto(fd, "afastado_de") : null;
  const afastado_ate = situacao === "afastado" && ehData(texto(fd, "afastado_ate")) ? texto(fd, "afastado_ate") : null;
  if (afastado_de && afastado_ate && afastado_ate < afastado_de) erros.afastado_ate = "O fim tem que ser no mesmo dia ou depois do início.";
  if (Object.keys(erros).length) return { erro: "Confira os campos destacados.", erros };

  const dados = {
    nome,
    funcao: funcao as Funcao,
    situacao,
    afastado_de,
    afastado_ate,
    horas_dia,
    intervalo_min,
    regime: regime as Regime,
    registro: texto(fd, "registro").slice(0, 40) || null,
    observacoes: texto(fd, "observacoes").slice(0, 500) || null,
    employee_id: employee || null,
    revisar: false,
  };
  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from("esc_colaboradores").update(dados).eq("id", id).eq("branch_id", branch_id);
    if (error) return { erro: /esc_colaboradores_func_filial_uidx|duplicate key/i.test(error.message) ? "Essa ficha do RH já está ligada a outra pessoa desta filial." : msgBanco(error.message) };
    await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "esc_colaboradores", registroId: id, novo: dados });
  } else {
    const { data: ult } = await supabase.from("esc_colaboradores").select("ordem").eq("branch_id", branch_id).order("ordem", { ascending: false }).limit(1).maybeSingle();
    const { data: novo, error } = await supabase
      .from("esc_colaboradores")
      .insert({ ...dados, branch_id, origem: employee ? "rh" : "manual", ordem: (ult?.ordem ?? 0) + 1 })
      .select("id")
      .single();
    if (error) return { erro: /esc_colaboradores_func_filial_uidx|duplicate key/i.test(error.message) ? "Essa ficha do RH já está na equipe desta filial." : msgBanco(error.message) };
    await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "esc_colaboradores", registroId: novo.id, novo: { ...dados, branch_id } });
  }
  revalidatePath(ROTA, "layout");
  return { ok: id ? "Dados da pessoa salvos." : "Pessoa incluída na equipe da escala." };
}

/** Tira a pessoa da equipe da escala (a ficha do RH não muda). */
export async function excluirColaborador(fd: FormData): Promise<void> {
  const sessao = await sessaoComAcesso();
  const id = texto(fd, "id");
  if (!UUID.test(id)) return;
  const supabase = await createClient();
  const { data: antigo } = await supabase.from("esc_colaboradores").select("nome, branch_id, employee_id, funcao, situacao").eq("id", id).maybeSingle();
  const { error } = await supabase.from("esc_colaboradores").delete().eq("id", id);
  if (error) throw new Error(msgBanco(error.message));
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "excluir", entidade: "esc_colaboradores", registroId: id, anterior: antigo ?? null });
  revalidatePath(ROTA, "layout");
}

/** Traz para a equipe da escala as pessoas do RH da filial que ainda não estão nela. */
export async function trazerDoRh(fd: FormData): Promise<void> {
  const sessao = await sessaoComAcesso();
  const branch_id = texto(fd, "branch_id");
  const ids = fd.getAll("employee_id").map(String).filter((v) => UUID.test(v));
  if (!UUID.test(branch_id) || !ids.length) return;
  const supabase = await createClient();
  const [{ data: rh }, { data: ja }, { data: ult }] = await Promise.all([
    supabase.from("employees").select("id, nome, cargo, status").in("id", ids),
    supabase.from("esc_colaboradores").select("employee_id").eq("branch_id", branch_id).not("employee_id", "is", null),
    supabase.from("esc_colaboradores").select("ordem").eq("branch_id", branch_id).order("ordem", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const tem = new Set((ja ?? []).map((x) => x.employee_id));
  const novos = (rh ?? []).filter((e) => !tem.has(e.id));
  if (!novos.length) return;
  const base = ult?.ordem ?? 0;
  const { error } = await supabase.from("esc_colaboradores").insert(
    novos.map((e, i) => ({ branch_id, employee_id: e.id, nome: e.nome, funcao: funcaoDoCargo(e.cargo), cargo_origem: e.cargo, situacao: e.status === "ativo" ? "ativo" : "afastado", origem: "rh", ordem: base + i + 1 })),
  );
  if (error) throw new Error(msgBanco(error.message));
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "esc_colaboradores", registroId: branch_id, novo: { do_rh: novos.length } });
  revalidatePath(ROTA, "layout");
}

// ---------------------------------------------------------------------------------------------------------------
// Simulação
// ---------------------------------------------------------------------------------------------------------------

/** Gera as opções do mês (uma filial ou todas as que a pessoa vê) e abre o resultado. */
export async function gerarSimulacao(_prev: EstadoEscala, fd: FormData): Promise<EstadoEscala> {
  const sessao = await sessaoComAcesso();
  const alvo = texto(fd, "filial");
  // período escolhido pelo RH: de que dia até que dia (no máximo 1 mês); conta para o mês do último dia
  const de = texto(fd, "de");
  const ate = texto(fd, "ate");
  const erroLivre = erroPeriodoLivre(de, ate);
  const periodo = erroLivre ? null : competenciaDoFim(ate);
  const jornada = Number(texto(fd, "jornada"));
  const qtd = Number(texto(fd, "opcoes"));
  if (!alvo || (alvo !== "todas" && !UUID.test(alvo))) return { erro: "Escolha a filial (ou todas)." };
  if (erroLivre) return { erro: erroLivre, erros: { periodo: erroLivre } };
  if (!periodo) return { erro: "Escolha as datas." };
  if (![40, 42, 44].includes(jornada)) return { erro: "Escolha a jornada semanal." };
  if (jornada > limiteSemanal(periodo.ano, periodo.mes)) return { erro: `Para ${String(periodo.mes).padStart(2, "0")}/${periodo.ano} o limite é ${limiteSemanal(periodo.ano, periodo.mes)} h/semana.` };
  if (![2, 3, 4].includes(qtd)) return { erro: "Escolha 2, 3 ou 4 opções." };
  const folgasForm = [...new Set(fd.getAll("folgas").map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  // sem folgas: o 5x2 sai com horário em todos os dias abertos e a loja marca as folgas no calendário (as regras ficam)
  const semFolgas = texto(fd, "sem_folgas") === "1";

  const todas = await filiaisDaEscala();
  const alvos = alvo === "todas" ? todas : todas.filter((f) => f.id === alvo);
  if (!alvos.length) return { erro: "Filial não encontrada na escala." };
  if (alvo !== "todas") {
    if (!folgasForm.length) return { erro: "Marque pelo menos um dia permitido para folga.", erros: { folgas: "Marque pelo menos um dia." } };
    const erro = erroFolgas(alvos[0].config, folgasForm);
    if (erro) return { erro, erros: { folgas: erro } };
  }

  // uma filial: quem o RH marcou como 12x36 no "Gerar opções" fica salvo na equipe e já entra nesta geração
  if (alvo !== "todas" && texto(fd, "doze_presente") === "1") {
    const marcados = new Set(fd.getAll("doze").map(String).filter((v) => UUID.test(v)));
    const f = alvos[0];
    const novoRegime = (id: string): Regime => (marcados.has(id) ? "12x36" : "5x2");
    const mudar = f.equipe.filter((p) => p.situacao === "ativo" && novoRegime(p.id) !== (p.regime ?? "5x2"));
    if (mudar.length) {
      const sb = await createClient();
      for (const regime of REGIMES) {
        const ids = mudar.filter((p) => novoRegime(p.id) === regime).map((p) => p.id);
        if (!ids.length) continue;
        const { error } = await sb.from("esc_colaboradores").update({ regime }).in("id", ids).eq("branch_id", f.id);
        if (error) return { erro: msgBanco(error.message) };
      }
      await registrarAuditoria(sb, {
        userId: sessao.id,
        acao: "editar",
        entidade: "esc_colaboradores",
        registroId: f.id,
        anterior: { regime: mudar.map((p) => ({ id: p.id, nome: p.nome, regime: p.regime ?? "5x2" })) },
        novo: { regime: mudar.map((p) => ({ id: p.id, nome: p.nome, regime: novoRegime(p.id) })) },
      });
      for (const p of mudar) p.regime = novoRegime(p.id);
    }
  }

  const lote = crypto.randomUUID();
  const linhas: {
    lote: string;
    branch_id: string;
    opcao: number;
    ano: number;
    mes: number;
    inicio: string | null;
    fim: string | null;
    jornada_semanal: number;
    folgas_permitidas: number[];
    config: Json;
    equipe: Json;
    cobertura: Json;
    alertas: Json;
    alertas_base: Json;
  }[] = [];
  const ignoradas: string[] = [];
  for (const f of alvos) {
    if (!f.equipe.length) {
      ignoradas.push(`${f.codigo} (sem equipe)`);
      continue;
    }
    try {
      const folgas = alvo === "todas" ? f.config.folgasPermitidas : folgasForm;
      const opcoes = gerarOpcoes(f.config, f.equipe, { ano: periodo.ano, mes: periodo.mes, jornadaSemanal: jornada, opcoes: qtd, folgasPermitidas: folgas, inicio: de, fim: ate, semFolgas });
      opcoes.forEach((o, i) =>
        linhas.push({
          lote,
          branch_id: f.id,
          opcao: i + 1,
          ano: o.ano,
          mes: o.mes,
          inicio: o.inicio ?? null,
          fim: o.fim ?? null,
          jornada_semanal: o.jornadaSemanal,
          folgas_permitidas: o.folgasPermitidas,
          config: { ...f.config, folgasPermitidas: o.folgasPermitidas, ...(semFolgas ? { semFolgas: true } : {}) } satisfies ConfigSimulacao as unknown as Json,
          equipe: o.equipe as unknown as Json,
          cobertura: o.cobertura as unknown as Json,
          alertas: o.alertas as unknown as Json,
          alertas_base: (o.alertasBase ?? o.alertas) as unknown as Json,
        }),
      );
    } catch (e) {
      ignoradas.push(`${f.codigo} (${e instanceof Error ? e.message : "erro"})`);
    }
  }
  if (!linhas.length) return { erro: `Nenhuma opção gerada: ${ignoradas.join("; ")}` };

  const supabase = await createClient();
  // várias filiais: grava em partes para não mandar tudo de uma vez
  for (let i = 0; i < linhas.length; i += 12) {
    const { error } = await supabase.from("esc_simulacoes").insert(linhas.slice(i, i + 12));
    if (error) {
      await supabase.from("esc_simulacoes").delete().eq("lote", lote);
      return { erro: msgBanco(error.message) };
    }
  }
  // uma filial: os dias marcados viram o padrão dela (como no sistema original)
  if (alvo !== "todas" && folgasForm.join() !== alvos[0].config.folgasPermitidas.join()) {
    await supabase.from("esc_filiais").update({ folgas_permitidas: folgasForm }).eq("branch_id", alvos[0].id);
  }
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "esc_simulacoes", registroId: lote, novo: { filiais: alvos.length, opcoes: linhas.length, ano: periodo.ano, mes: periodo.mes, de, ate, jornada, sem_folgas: semFolgas } });
  revalidatePath(ROTA, "layout");
  const qs = ignoradas.length ? `?ignoradas=${encodeURIComponent(ignoradas.join("; ").slice(0, 600))}` : "";
  redirect(`${ROTA}/simulacao/${lote}${qs}`);
}

/** Grava na opção só se ninguém mudou desde que ela foi lida. `mudou`: outra pessoa gravou antes, e nada foi alterado. */
async function gravarSobre(supabase: Awaited<ReturnType<typeof createClient>>, s: Simulacao, valores: Database["public"]["Tables"]["esc_simulacoes"]["Update"]) {
  const { data, error } = await supabase.from("esc_simulacoes").update(valores).eq("id", s.id).eq("atualizado_em", s.atualizadoEm).select("id");
  return error ? { erro: msgBanco(error.message) } : { mudou: !data.length };
}

/** `mudou`: a escala na tela está velha; o calendário busca a de agora e a pessoa confere. */
export type RespostaAjuste = { erro?: string; ok?: string; movidaDe?: number | null; mudou?: boolean };
const ESCALA_MUDOU: RespostaAjuste = { erro: "Outra pessoa (ou outra janela sua) mudou esta escala depois que você abriu a tela, e o seu ajuste não foi salvo. O calendário já foi atualizado: confira e salve de novo.", mudou: true };

/**
 * Ajuste de um dia no calendário: recalcula horas, cobertura e pendências e grava. O `modo` leva o novo horário também
 * para os outros dias da pessoa: "mesmo_horario" (dias com a mesma entrada e saída) ou "grupo" (todos os dias de
 * segunda a sexta, todos os sábados ou todos os domingos do período, conforme o dia escolhido). Folga não replica.
 * `lida` é a versão que está na tela (Simulacao.atualizadoEm): se a escala mudou depois dela, nada é gravado.
 */
export async function ajustarDia(simId: string, ajuste: AjusteTurno, modo: ModoAjuste | boolean = "dia", lida?: string): Promise<RespostaAjuste> {
  const sessao = await sessaoComAcesso();
  if (!UUID.test(simId) || !UUID.test(ajuste.pessoaId) || !Number.isInteger(ajuste.data)) return { erro: "Dados inválidos." };
  if (ajuste.status !== "trabalho" && ajuste.status !== "folga") return { erro: "Escolha trabalho ou folga." };
  const m: ModoAjuste = modo === true ? "mesmo_horario" : modo === "mesmo_horario" || modo === "grupo" ? modo : "dia";
  const s = await simulacao(simId);
  if (!s) return { erro: "Opção não encontrada." };
  if (s.situacao !== "rascunho") return { erro: "Escala oficial não muda. Gere uma nova opção." };
  if (lida && lida !== s.atualizadoEm) return ESCALA_MUDOU;
  const pessoa = s.equipe.find((p) => p.id === ajuste.pessoaId);
  const era = diasPorExtenso(s, pessoa?.turnos ?? []);
  let movidaDe: number | null = null;
  let outrosDias: number[] = [];
  const grupo = grupoDoDia(s.cobertura.find((c) => c.data === ajuste.data)?.dia ?? "seg");
  try {
    if (m !== "dia" && ajuste.status === "trabalho") ({ movidaDe, outrosDias } = ajustarVariosDias(s.config, s, ajuste, m));
    else movidaDe = ajustarTurno(s.config, s, ajuste).movidaDe;
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Não deu para ajustar esse dia." };
  }
  const supabase = await createClient();
  const { erro, mudou } = await gravarSobre(supabase, s, {
    equipe: s.equipe as unknown as Json,
    cobertura: s.cobertura as unknown as Json,
    alertas: s.alertas as unknown as Json,
    alertas_base: (s.alertasBase ?? null) as unknown as Json,
    analise_pendente: true,
  });
  if (erro) return { erro };
  if (mudou) return ESCALA_MUDOU;
  const dias = diferencas(era, diasPorExtenso(s, pessoa?.turnos ?? []));
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "editar",
    entidade: "esc_simulacoes",
    registroId: simId,
    anterior: dias.anterior,
    novo: { filial: s.filial.codigo, opcao: s.opcao, pessoa: pessoa?.nome, ...dias.novo },
  });
  revalidatePath(`${ROTA}/simulacao/${s.lote}`);
  const onde = m === "grupo" ? (grupo === "seg_sex" ? " (segunda a sexta)" : ` (${ROTULO_GRUPO[grupo]})`) : "";
  const replicados = outrosDias.length ? ` Mesmo horário aplicado em mais ${outrosDias.length} dia(s)${onde}: ${outrosDias.map((d) => rotuloData(s, d)).join(", ")}.` : "";
  // escala gerada sem folgas: diz quantas semanas inteiras da pessoa ainda estão sem os dois descansos
  let folgasLoja = "";
  if (s.semFolgas && ajuste.status === "folga") {
    const faltam = pessoa ? semanasForaDo5x2(s, pessoa).faltam : [];
    const primeiro = pessoa?.nome.split(" ")[0] ?? "a pessoa";
    folgasLoja = faltam.length
      ? ` ${primeiro} ainda tem ${faltam.length} semana(s) sem os dois descansos: ${faltam.map((w) => `${rotuloData(s, w.dias[0].data)} a ${rotuloData(s, w.dias[6].data)}`).join(", ")}.`
      : ` ${primeiro} já tem os dois descansos em todas as semanas inteiras.`;
  }
  return { ok: `Ajuste salvo.${replicados} Cobertura e pendências recalculadas.${movidaDe ? ` Folga trocada: ${rotuloData(s, movidaDe)} → ${rotuloData(s, ajuste.data)}.` : ""}${folgasLoja}`, movidaDe };
}

/** "Atualizar pendências": registra o que foi resolvido, o que continua e o que é novo. */
export async function reanalisarSimulacao(fd: FormData): Promise<void> {
  await sessaoComAcesso();
  const id = texto(fd, "id");
  if (!UUID.test(id)) return;
  const s = await simulacao(id);
  if (!s || s.situacao !== "rascunho") return;
  const volta = voltaDe(fd, s.lote);
  reanalisar(s.config, s);
  const { erro, mudou } = await gravarSobre(await createClient(), s, {
    equipe: s.equipe as unknown as Json,
    cobertura: s.cobertura as unknown as Json,
    alertas: s.alertas as unknown as Json,
    alertas_base: s.alertasBase as unknown as Json,
    analise: s.analise as unknown as Json,
    analise_pendente: false,
    analisado_em: new Date().toISOString(),
  });
  if (erro) redirect(comMsg(volta, "erro", erro));
  if (mudou) redirect(comMsg(volta, "erro", "A escala mudou enquanto as pendências eram conferidas. Clique de novo em “Atualizar pendências”."));
  revalidatePath(`${ROTA}/simulacao/${s.lote}`);
  const a = s.analise;
  redirect(comMsg(volta, "ok", a && a.atuais === 0 ? "Pendências atualizadas: nenhuma pendência nesta opção." : `Pendências atualizadas: ${a?.resolvidas ?? 0} resolvida(s), ${a?.continuam ?? 0} continuam e ${a?.novas ?? 0} nova(s).`));
}

/** Tira a oficial do período e põe esta no lugar. Devolve a que saiu (`data`), ou nulo se não havia. */
async function trocarOficial(supabase: Awaited<ReturnType<typeof createClient>>, s: Simulacao, continua: boolean) {
  const troca = await supabase.rpc("esc_publicar", { p_id: s.id, p_continua: continua, p_lida_em: s.atualizadoEm });
  if (troca.error?.code !== FUNCAO_NAO_EXISTE) return troca;
  // enquanto a migração 0262 não é aplicada, são duas gravações (o banco não aceita duas oficiais no período)
  const { data: anterior, error } = await supabase.from("esc_simulacoes").select("id").eq("branch_id", s.branchId).eq("ano", s.ano).eq("mes", s.mes).eq("situacao", "oficial").maybeSingle();
  if (error) return { data: null, error };
  if (anterior) {
    const saiu = await supabase.from("esc_simulacoes").update({ situacao: "substituida" }).eq("id", anterior.id);
    if (saiu.error) return { data: null, error: saiu.error };
  }
  const entrou = await supabase.from("esc_simulacoes").update({ situacao: "oficial", continua }).eq("id", s.id);
  return { data: anterior?.id ?? null, error: entrou.error };
}

/**
 * Publica a opção como escala oficial do período da filial (a anterior do mesmo período vira "substituída"). Com
 * "segue até ser alterada", ela continua valendo nos próximos períodos até outra ser publicada. Tudo o que impede de
 * publicar é conferido antes de mexer na anterior.
 */
export async function publicarSimulacao(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoComAcesso();
  const id = texto(fd, "id");
  const s = UUID.test(id) ? await simulacao(id) : null;
  if (s?.situacao !== "rascunho") return { erro: "Esta opção já foi publicada ou descartada. Atualize a página." };
  const volta = voltaDe(fd, s.lote);
  const lida = texto(fd, "lida");
  if (lida && lida !== s.atualizadoEm) redirect(comMsg(volta, "erro", "Esta escala mudou depois que você abriu a tela. Confira como ela ficou e publique de novo."));
  if (s.analisePendente) redirect(comMsg(volta, "erro", "Atualize as pendências antes de publicar."));
  if (s.alertas.length) redirect(comMsg(volta, "erro", "Resolva as pendências antes de publicar a escala oficial."));
  const continua = texto(fd, "continua") === "1";
  if (continua && !temSemanaCompleta(s)) redirect(comMsg(volta, "erro", "Para seguir nos próximos períodos, a escala precisa ter pelo menos uma semana inteira (segunda a domingo). Publique sem “segue até ser alterada” ou escolha um período maior."));
  const supabase = await createClient();
  const { data: substituiu, error } = await trocarOficial(supabase, s, continua);
  if (error) redirect(comMsg(volta, "erro", `Não publiquei: ${msgBanco(error.message)}`));
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "esc_simulacoes", registroId: id, novo: { situacao: "oficial", continua, filial: s.filial.codigo, ano: s.ano, mes: s.mes, substituiu } });
  revalidatePath(ROTA, "layout");
  redirect(
    comMsg(
      volta,
      "ok",
      `Escala oficial de ${rotuloPeriodo(s)} publicada para ${s.filial.codigo}.${continua ? " Ela segue valendo nos próximos períodos até outra ser publicada." : ""}${substituiu ? " A anterior ficou como substituída." : ""}`,
    ),
  );
}

/** Liga ou desliga o "segue até ser alterada" de uma escala oficial. */
export async function alternarContinua(fd: FormData): Promise<void> {
  const sessao = await sessaoComAcesso();
  const id = texto(fd, "id");
  if (!UUID.test(id)) return;
  const s = await simulacao(id);
  if (!s || s.situacao !== "oficial") return;
  const volta = voltaDe(fd, s.lote);
  const continua = texto(fd, "continua") === "1";
  const supabase = await createClient();
  const { error } = await supabase.from("esc_simulacoes").update({ continua }).eq("id", id);
  if (error) redirect(comMsg(volta, "erro", msgBanco(error.message)));
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "esc_simulacoes", registroId: id, anterior: { continua: s.continua }, novo: { continua } });
  revalidatePath(ROTA, "layout");
  redirect(comMsg(volta, "ok", continua ? "A escala segue valendo nos próximos períodos até outra ser publicada." : "A escala deixou de seguir: vale só para o período dela."));
}

/** Apaga os rascunhos do lote (a escala oficial, se houver, fica). */
export async function descartarLote(fd: FormData): Promise<void> {
  const sessao = await sessaoComAcesso();
  const lote = texto(fd, "lote");
  if (!UUID.test(lote)) return;
  const supabase = await createClient();
  const { error, count } = await supabase.from("esc_simulacoes").delete({ count: "exact" }).eq("lote", lote).eq("situacao", "rascunho");
  if (error) throw new Error(msgBanco(error.message));
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "excluir", entidade: "esc_simulacoes", registroId: lote, anterior: { rascunhos: count ?? 0 } });
  revalidatePath(ROTA, "layout");
  redirect(`${ROTA}/simulador`);
}
