// Central de pendências (servidor): o que precisa de ação agora, reunido de todos os módulos.
// Cada contagem passa pela RLS do banco (cada papel só conta o que pode ver) e cada item só aparece para quem pode
// abrir a tela de destino (mesma regra do menu). O link já leva para a tela filtrada.
//
// Verificação que falha não vira zero: fica anotada (area + o que não deu para ver) e o módulo não aparece "em dia".
import type { Sessao } from "@/lib/auth/session";
import { daGestao, filtrarCaixa, linkCaixa, type FiltroCaixa } from "@/lib/caixa/situacoes";
import { categoriasQueAtende } from "@/lib/chamados/rotulos";
import { filtrarSituacao, linkChamados, type Situacao } from "@/lib/chamados/situacoes";
import { janelaAVencer, linkPendencias, ROTULO_A_VENCER, STATUS_PENDENCIA_ABERTA } from "@/lib/conciliacao/pendencias-link";
import { resumoAso } from "@/lib/data/aso";
import { contar, dados, FUNCAO_NAO_EXISTE, mensagemDoErro } from "@/lib/data/consulta";
import { checklistsParaMim, linkChecklists } from "@/lib/data/coordenacao";
import { recusadoDesde } from "@/lib/data/ponto";
import { CHAVE_LEMBRETE_DRE, lerLembreteDre, mesesAtrasadosDre } from "@/lib/financeiro/dre-lembrete";
import { podeAcessar } from "@/lib/nav";
import { telaDaIntegracao } from "@/lib/integracoes/saude";
import { INICIO_OPERACAO, vencimentoMinimoPendencias } from "@/lib/operacao";
import { montarCentral, type AreaPendencia, type CentralPendencias, type Falha, type Pendencia } from "@/lib/pendencias/central";
import { linkAso } from "@/lib/rh/aso";
import { competenciaAtual, rotuloCompetencia, somarMeses } from "@/lib/rh/competencia";
import { createClient } from "@/lib/supabase/server";
import { diasAtras, hojeBrasil, limitesDoMes, somarDias } from "@/lib/validacao/datas";
import { graves, naoConferidos, regraDe } from "@/lib/conferencia/regras";
import { ultimaConferencia } from "./conferencia";

const plural = (n: number, um: string, varios: string) => (n === 1 ? um : varios);

/** Módulos que a central acompanha para esta pessoa. */
export function modulosMonitorados(sessao: Sessao): { area: AreaPendencia; href: string }[] {
  const pode = (rota: string) => podeAcessar(sessao.papel, rota, sessao.telasExtras, sessao.bloqueios);
  const financeiro = sessao.papel === "admin" || sessao.papel === "financeiro";
  const modulos: { area: AreaPendencia; href: string; ve: boolean }[] = [
    { area: "Caixa", href: financeiro ? "/financeiro/diferenca-caixa" : "/caixa", ve: (financeiro && pode("/financeiro/diferenca-caixa")) || pode("/caixa") },
    { area: "DDA x Trier", href: "/conciliacao/pendencias", ve: pode("/conciliacao/pendencias") },
    { area: "DRE", href: "/financeiro/dre", ve: pode("/financeiro/dre") && (financeiro || sessao.papel === "contador") },
    { area: "Folha", href: "/rh/lancamentos", ve: pode("/rh/lancamentos") },
    { area: "RH", href: "/rh/aso", ve: pode("/rh/aso") },
    { area: "Ponto", href: "/ponto/ajustes", ve: pode("/ponto/ajustes") },
    { area: "Chamados", href: "/chamados", ve: pode("/chamados") },
    { area: "Coordenação", href: "/coordenacao", ve: pode("/coordenacao") },
    { area: "Acessos", href: "/configuracoes/acessos", ve: sessao.papel === "admin" && pode("/configuracoes/acessos") },
    { area: "Alvarás", href: "/filiais/alvaras", ve: sessao.papel === "admin" },
    { area: "Fluxo de caixa", href: "/financeiro/fluxo-caixa", ve: sessao.cargo === "diretor_geral" && pode("/financeiro/fluxo-caixa") },
    { area: "Integrações", href: "/configuracoes/saude", ve: pode("/configuracoes/saude") },
    { area: "Conferência", href: "/configuracoes/conferencia", ve: sessao.papel === "admin" && pode("/configuracoes/conferencia") },
  ];
  return modulos.filter((m) => m.ve).map(({ area, href }) => ({ area, href }));
}

type Erro = { message: string };

/** Filiais com marcação no mês e sem o ponto fechado. Antes da migração 0241 só dá para saber se falta alguma: `codigos` vem null. */
async function pontoAFechar(supabase: Awaited<ReturnType<typeof createClient>>, mes: string): Promise<{ falta: boolean; codigos: string[] | null }> {
  const { data, error } = await supabase.rpc("ponto_filiais_a_fechar", { p_competencia: `${mes}-01` });
  if (!error) return { falta: data.length > 0, codigos: data.map((f) => f.codigo) };
  if (error.code !== FUNCAO_NAO_EXISTE) throw error;
  const { inicio, fim } = limitesDoMes(mes);
  const fechadas = (await dados(supabase.from("ponto_fechamentos").select("branch_id").eq("competencia", `${mes}-01`).eq("status", "fechado"))).map((f) => f.branch_id);
  // basta uma: contar o mês inteiro passa pela regra de acesso linha a linha e demora
  const marcacao = supabase.from("ponto_marcacoes").select("id").eq("anulada", false).gte("momento", inicio).lt("momento", fim).limit(1);
  return { falta: (await dados(fechadas.length ? marcacao.not("branch_id", "in", `(${fechadas.join(",")})`) : marcacao)).length > 0, codigos: null };
}

export async function carregarPendencias(sessao: Sessao): Promise<CentralPendencias> {
  const supabase = await createClient();
  const agora = Date.now();
  const hoje = hojeBrasil(agora);
  const ontem = diasAtras(1, agora);
  // a contagem não tem data de início: o endereço leva uma anterior a tudo, para a lista mostrar os mesmos registros
  const desdeSempre = "2020-01-01";
  const comp = competenciaAtual();
  const compAnterior = somarMeses(comp, -1);
  const pode = (rota: string) => podeAcessar(sessao.papel, rota, sessao.telasExtras, sessao.bloqueios);
  const financeiro = sessao.papel === "admin" || sessao.papel === "financeiro";

  const out: Pendencia[] = [];
  const falhas: Falha[] = [];
  let verificadas = 0;
  /** Faz a verificação e devolve o resultado; se falhar, anota e devolve null (null nunca é "zero"). */
  const verificar = async <T>(area: AreaPendencia, verificacao: string, ler: () => PromiseLike<T>): Promise<T | null> => {
    try {
      const r = await ler();
      verificadas += 1;
      return r;
    } catch (e) {
      falhas.push({ area, verificacao });
      console.error(`[pendencias] ${area} · ${verificacao}:`, mensagemDoErro(e));
      return null;
    }
  };
  const quantos = (area: AreaPendencia, verificacao: string, consulta: () => PromiseLike<{ count: number | null; error: Erro | null }>) => verificar(area, verificacao, () => contar(consulta()));
  /** Lê linhas (não contagem). */
  const linhas = <T>(area: AreaPendencia, verificacao: string, consulta: () => PromiseLike<{ data: T; error: Erro | null }>) =>
    verificar(area, verificacao, async () => {
      const { data, error } = await consulta();
      if (error) throw error;
      return { data };
    });

  const quebras = () => supabase.from("caixa_diferencas").select("id", { count: "exact", head: true }).eq("classe", "quebra").gte("dia", INICIO_OPERACAO);
  const caixaEm = (situacao: FiltroCaixa) => filtrarCaixa(supabase.from("caixa_diferencas").select("id", { count: "exact", head: true }).gte("dia", INICIO_OPERACAO).lte("dia", hoje), situacao, agora);

  const tarefas: Promise<void>[] = [];

  // ---------- Caixa ----------
  if (financeiro && pode("/financeiro/diferenca-caixa")) {
    tarefas.push(
      (async () => {
        const [paraDecidir, aguardando, atrasadas, semFuncionario, abertasSemGestor, ontemLido, errosColeta] = await Promise.all([
          quantos("Caixa", "quebras para decidir", () => caixaEm("justificada")),
          quantos("Caixa", "quebras sem justificativa", () => caixaEm("pendente")),
          quantos("Caixa", "quebras paradas", () => caixaEm("parada")),
          quantos("Caixa", "quebras sem funcionário", () => caixaEm("sem_funcionario")),
          quantos("Caixa", "quebras sem gestor", () => caixaEm("sem_gestor")),
          quantos("Caixa", "busca dos caixas de ontem", () => supabase.from("caixa_coletas").select("dia", { count: "exact", head: true }).eq("dia", ontem)),
          quantos("Caixa", "erros da busca no Trier", () => supabase.from("caixa_coletas").select("dia", { count: "exact", head: true }).eq("status", "erro").gte("dia", diasAtras(7, agora))),
        ]);
        if (paraDecidir)
          out.push({
            id: "caixa-decidir",
            severidade: "alto",
            area: "Caixa",
            quantidade: paraDecidir,
            minha: true,
            href: linkCaixa("justificada"),
            titulo: `${paraDecidir} ${plural(paraDecidir, "quebra justificada esperando", "quebras justificadas esperando")} a sua decisão`,
            detalhe: "Manter o desconto na folha ou abonar.",
          });
        if (semFuncionario)
          out.push({
            id: "caixa-sem-funcionario",
            severidade: "alto",
            area: "Caixa",
            quantidade: semFuncionario,
            href: linkCaixa("sem_funcionario"),
            titulo: `${semFuncionario} ${plural(semFuncionario, "quebra sem funcionário ligado", "quebras sem funcionário ligado")}`,
            detalhe: "Não entram na folha até ligar o operador do Trier ao cadastro (botão “Operadores × funcionários”).",
          });
        if (abertasSemGestor)
          out.push({
            id: "caixa-sem-gestor",
            severidade: "alto",
            area: "Caixa",
            quantidade: abertasSemGestor,
            href: linkCaixa("sem_gestor"),
            titulo: `${abertasSemGestor} ${plural(abertasSemGestor, "quebra em aberto sem gestor", "quebras em aberto sem gestor")}`,
            detalhe: "Escolha o gestor da loja (botão “Gestores das lojas”) para alguém justificar.",
          });
        if (atrasadas)
          out.push({
            id: "caixa-atrasadas",
            severidade: "alto",
            area: "Caixa",
            quantidade: atrasadas,
            href: linkCaixa("parada"),
            titulo: `${atrasadas} ${plural(atrasadas, "quebra parada", "quebras paradas")} há mais de 5 dias sem justificativa`,
            detalhe: "Cobre o gestor da loja antes do fechamento da folha.",
          });
        else if (aguardando)
          out.push({
            id: "caixa-aguardando",
            severidade: "atencao",
            area: "Caixa",
            quantidade: aguardando,
            href: linkCaixa("pendente"),
            titulo: `${aguardando} ${plural(aguardando, "quebra aguardando", "quebras aguardando")} justificativa do gestor`,
          });
        if (ontemLido === 0)
          out.push({
            id: "caixa-ontem",
            severidade: "atencao",
            area: "Caixa",
            quantidade: 1,
            minha: true,
            href: "/financeiro/diferenca-caixa",
            titulo: "Os caixas de ontem ainda não foram buscados no Trier",
            detalhe: "Use “Buscar do Trier” com o dia de ontem.",
          });
        if (errosColeta)
          out.push({
            id: "caixa-erros",
            severidade: "atencao",
            area: "Caixa",
            quantidade: errosColeta,
            href: linkCaixa("", { de: diasAtras(7, agora) }),
            titulo: `${errosColeta} ${plural(errosColeta, "leitura de loja com erro", "leituras de loja com erro")} na busca do Trier (últimos 7 dias)`,
            detalhe: "Busque de novo marcando “buscar de novo”.",
          });
      })(),
    );
  } else if (sessao.papel === "coordenador") {
    // coordenador de vendas: acompanha as quebras da regional (quem justifica é o gestor de cada loja)
    tarefas.push(
      (async () => {
        const n = await quantos("Caixa", "quebras da regional", () => quebras().eq("andamento", "pendente"));
        if (n)
          out.push({
            id: "caixa-regional",
            severidade: "atencao",
            area: "Caixa",
            quantidade: n,
            minha: false,
            href: "/caixa?ver=sem_justificativa",
            titulo: `${n} ${plural(n, "quebra de caixa", "quebras de caixa")} sem justificativa na regional`,
            detalhe: "Cobre os gestores das lojas: a justificativa precisa estar registrada antes do fechamento da folha.",
          });
      })(),
    );
  } else if (pode("/caixa")) {
    // gestor (justifica) ou colaborador (só vê a dele)
    tarefas.push(
      (async () => {
        const comoGestor = await quantos("Caixa", "quebras para justificar", () => daGestao(quebras().eq("andamento", "pendente"), sessao));
        if (comoGestor) {
          out.push({
            id: "caixa-justificar",
            severidade: "alto",
            area: "Caixa",
            quantidade: comoGestor,
            minha: true,
            href: "/caixa?ver=justificar",
            titulo: `${comoGestor} ${plural(comoGestor, "quebra de caixa", "quebras de caixa")} para você justificar`,
            detalhe: "Registre o que aconteceu antes do fechamento da folha.",
          });
          return;
        }
        const minhas = await quantos("Caixa", "suas quebras de caixa", () => quebras().eq("andamento", "pendente"));
        if (minhas)
          out.push({
            id: "caixa-minhas",
            severidade: "info",
            area: "Caixa",
            quantidade: minhas,
            minha: true,
            href: "/caixa",
            titulo: `Você tem ${minhas} ${plural(minhas, "quebra de caixa", "quebras de caixa")}`,
            detalhe: "Justifique para o seu gestor: é ele quem registra no sistema.",
          });
      })(),
    );
  }

  // ---------- Conciliação ----------
  if (pode("/conciliacao/pendencias")) {
    tarefas.push(
      (async () => {
        // a que venceu até ontem saiu das telas (vencimentoMinimoPendencias): não há mais aviso de pendência vencida
        const abertas = () => supabase.from("conc_pendencias").select("chave", { count: "exact", head: true }).in("status", STATUS_PENDENCIA_ABERTA).gte("vencimento", vencimentoMinimoPendencias());
        const janela = janelaAVencer(agora);
        const [aVencer, minhas, total] = await Promise.all([
          quantos("DDA x Trier", "pendências que vencem em 3 dias", () => abertas().gte("vencimento", janela.de).lte("vencimento", janela.ate)),
          quantos("DDA x Trier", "pendências atribuídas a você", () => abertas().eq("responsavel", sessao.id)),
          quantos("DDA x Trier", "pendências em aberto", () => abertas()),
        ]);
        if (aVencer)
          out.push({
            id: "conc-a-vencer",
            severidade: "alto",
            area: "DDA x Trier",
            quantidade: aVencer,
            prazo: "vencendo",
            total: total ?? undefined,
            href: linkPendencias({ vencimento: janela, ordem: "vencimento" }),
            titulo: `${aVencer} ${plural(aVencer, "pendência vence", "pendências vencem")} ${ROTULO_A_VENCER}`,
          });
        if (minhas)
          out.push({
            id: "conc-minhas",
            severidade: "alto",
            area: "DDA x Trier",
            quantidade: minhas,
            minha: true,
            href: linkPendencias({ responsavel: sessao.id }),
            titulo: `${minhas} ${plural(minhas, "pendência atribuída", "pendências atribuídas")} a você`,
          });
        if (!aVencer && total)
          out.push({
            id: "conc-abertas",
            severidade: "atencao",
            area: "DDA x Trier",
            quantidade: total,
            href: linkPendencias(),
            titulo: `${total} ${plural(total, "pendência de conciliação", "pendências de conciliação")} em aberto`,
          });
      })(),
    );
  }

  // ---------- Folha (lançamentos para a contabilidade) ----------
  if (pode("/rh/lancamentos")) {
    tarefas.push(
      (async () => {
        const pendentesDe = (competencia: string) => () => supabase.from("folha_observacoes").select("employee_id", { count: "exact", head: true }).eq("pendente", true).eq("competencia", `${competencia}-01`);
        const [obsAtual, obsAnterior] = await Promise.all([quantos("Folha", "observações deste mês", pendentesDe(comp)), quantos("Folha", "observações do mês passado", pendentesDe(compAnterior))]);
        if (obsAnterior)
          out.push({
            id: "folha-obs-anterior",
            severidade: "alto",
            area: "Folha",
            quantidade: obsAnterior,
            href: `/rh/lancamentos?competencia=${compAnterior}&so=pendentes`,
            titulo: `${obsAnterior} ${plural(obsAnterior, "observação pendente", "observações pendentes")} na folha do mês passado`,
            detalhe: "Resolva ou desmarque “pendente” antes de mandar para a contabilidade.",
          });
        if (obsAtual)
          out.push({
            id: "folha-obs-atual",
            severidade: "atencao",
            area: "Folha",
            quantidade: obsAtual,
            href: `/rh/lancamentos?competencia=${comp}&so=pendentes`,
            titulo: `${obsAtual} ${plural(obsAtual, "observação pendente", "observações pendentes")} na folha deste mês`,
          });
      })(),
    );
  }

  // ---------- Alvarás e licenças das filiais (só o administrador cuida) ----------
  if (sessao.papel === "admin") {
    tarefas.push(
      (async () => {
        const em60dias = somarDias(hoje, 60);
        const docs = () => supabase.from("filial_documentos").select("id, branches!inner(ativo)", { count: "exact", head: true }).eq("branches.ativo", true);
        const [vencidos, semDocumento, vencendo] = await Promise.all([
          quantos("Alvarás", "documentos vencidos", () => docs().lt("vencimento", hoje).neq("andamento", "sem_documento")),
          // "sem documento" vale com qualquer data; o desatualizado com data passada já entrou em vencidos
          quantos("Alvarás", "documentos que faltam", () => docs().or(`andamento.eq.sem_documento,and(andamento.eq.desatualizado,or(vencimento.is.null,vencimento.gte.${hoje}))`)),
          quantos("Alvarás", "documentos vencendo", () => docs().gte("vencimento", hoje).lte("vencimento", em60dias).not("andamento", "in", "(sem_documento,desatualizado)")),
        ]);
        if (vencidos)
          out.push({
            id: "alvaras-vencidos",
            severidade: "critico",
            area: "Alvarás",
            quantidade: vencidos,
            prazo: "vencido",
            href: "/filiais/alvaras?situacao=vencido",
            titulo: `${vencidos} ${plural(vencidos, "alvará/licença vencido", "alvarás/licenças vencidos")} nas filiais`,
          });
        if (semDocumento)
          out.push({
            id: "alvaras-sem-documento",
            severidade: "alto",
            area: "Alvarás",
            quantidade: semDocumento,
            href: "/filiais/alvaras?situacao=sem_documento",
            titulo: `${semDocumento} ${plural(semDocumento, "documento de filial falta ou está desatualizado", "documentos de filial faltam ou estão desatualizados")}`,
          });
        if (vencendo)
          out.push({
            id: "alvaras-vencendo",
            severidade: "atencao",
            area: "Alvarás",
            quantidade: vencendo,
            prazo: "vencendo",
            href: "/filiais/alvaras?situacao=vencendo",
            titulo: `${vencendo} ${plural(vencendo, "alvará/licença vence", "alvarás/licenças vencem")} nos próximos 60 dias`,
          });
      })(),
    );
  }

  // ---------- RH: ASO ----------
  if (pode("/rh/aso")) {
    tarefas.push(
      (async () => {
        // por funcionário, com a mesma conta da tela de ASO: o número daqui é o tamanho da lista que o link abre
        const [aso, assinaturas] = await Promise.all([
          verificar("RH", "situação dos ASOs", resumoAso),
          quantos("RH", "documentos a assinar", () => supabase.from("employee_documents").select("id", { count: "exact", head: true }).eq("ativo", true).eq("assinatura", "aguardando")),
        ]);
        if (aso?.vencido)
          out.push({
            id: "aso-vencidos",
            severidade: "critico",
            area: "RH",
            quantidade: aso.vencido,
            prazo: "vencido",
            href: linkAso("vencido"),
            titulo: `${aso.vencido} ${plural(aso.vencido, "funcionário com ASO vencido", "funcionários com ASO vencido")}`,
          });
        if (aso?.sem_aso)
          out.push({
            id: "aso-sem-registro",
            severidade: "atencao",
            area: "RH",
            quantidade: aso.sem_aso,
            href: linkAso("sem_aso"),
            titulo: `${aso.sem_aso} ${plural(aso.sem_aso, "funcionário sem ASO registrado", "funcionários sem ASO registrado")}`,
            detalhe: "Registre o exame na ficha de cada um: sem ele o sistema não avisa o vencimento.",
          });
        if (aso?.vencendo)
          out.push({
            id: "aso-vencendo",
            severidade: "atencao",
            area: "RH",
            quantidade: aso.vencendo,
            prazo: "vencendo",
            href: linkAso("vencendo"),
            titulo: `${aso.vencendo} ${plural(aso.vencendo, "ASO vence", "ASOs vencem")} nos próximos 30 dias`,
          });
        if (aso?.sem_validade)
          out.push({
            id: "aso-sem-validade",
            severidade: "atencao",
            area: "RH",
            quantidade: aso.sem_validade,
            href: linkAso("sem_validade"),
            titulo: `${aso.sem_validade} ${plural(aso.sem_validade, "ASO sem validade informada", "ASOs sem validade informada")}`,
            detalhe: "Sem a data, não dá para saber se está em dia.",
          });
        if (assinaturas)
          out.push({
            id: "assinaturas-aguardando",
            severidade: "atencao",
            area: "RH",
            quantidade: assinaturas,
            href: "/rh/assinaturas",
            titulo: `${assinaturas} ${plural(assinaturas, "documento aguarda", "documentos aguardam")} a assinatura do funcionário`,
          });
      })(),
    );
  }

  // ---------- Chamados ----------
  if (pode("/chamados")) {
    tarefas.push(
      (async () => {
        const tickets = () => supabase.from("tickets").select("id", { count: "exact", head: true });
        // quem só atende manutenção é cobrado só dela; os outros setores contam todos os chamados que a pessoa vê
        const setores = categoriasQueAtende(sessao);
        const atende = setores.length > 0;
        const categoria = setores.length === 1 && setores[0] === "manutencao" ? "manutencao" : undefined;
        const daFila = (situacao: Situacao) => filtrarSituacao(categoria ? tickets().eq("categoria", categoria) : tickets(), situacao, agora);
        const [slaEstourado, criticos, semResponsavel, aguardandoMim, meusAtendimentos] = await Promise.all([
          atende ? quantos("Chamados", "SLA estourado", () => daFila("sla_estourado")) : 0,
          quantos("Chamados", "chamados críticos", () => daFila("abertos").eq("prioridade", "critica")),
          atende ? quantos("Chamados", "chamados sem responsável", () => daFila("sem_responsavel")) : 0,
          quantos("Chamados", "chamados esperando a sua resposta", () => tickets().eq("status", "aguardando_usuario").eq("solicitante", sessao.id)),
          quantos("Chamados", "chamados com você", () => filtrarSituacao(tickets(), "abertos", agora).eq("responsavel", sessao.id)),
        ]);
        if (slaEstourado)
          out.push({
            id: "chamados-sla",
            severidade: "critico",
            area: "Chamados",
            quantidade: slaEstourado,
            prazo: "vencido",
            href: linkChamados({ situacao: "sla_estourado", categoria }),
            titulo: `${slaEstourado} ${plural(slaEstourado, "chamado com SLA estourado", "chamados com SLA estourado")}`,
            detalhe: "Passou do prazo de primeira resposta e ninguém respondeu.",
          });
        if (criticos)
          out.push({
            id: "chamados-criticos",
            severidade: "critico",
            area: "Chamados",
            quantidade: criticos,
            href: linkChamados({ prioridade: "critica", categoria }),
            titulo: `${criticos} ${plural(criticos, "chamado crítico", "chamados críticos")} em aberto`,
          });
        if (aguardandoMim)
          out.push({
            id: "chamados-aguardando",
            severidade: "alto",
            area: "Chamados",
            quantidade: aguardandoMim,
            minha: true,
            href: linkChamados({ situacao: "aguardando_usuario", visao: "meus" }),
            titulo: `${aguardandoMim} ${plural(aguardandoMim, "chamado seu espera", "chamados seus esperam")} uma resposta sua`,
          });
        if (semResponsavel)
          out.push({
            id: "chamados-sem-responsavel",
            severidade: "alto",
            area: "Chamados",
            quantidade: semResponsavel,
            href: linkChamados({ situacao: "sem_responsavel", categoria }),
            titulo: `${semResponsavel} ${plural(semResponsavel, "chamado sem responsável", "chamados sem responsável")}`,
          });
        if (meusAtendimentos)
          out.push({
            id: "chamados-meus",
            severidade: "atencao",
            area: "Chamados",
            quantidade: meusAtendimentos,
            minha: true,
            href: linkChamados({ visao: "atendo" }),
            titulo: `${meusAtendimentos} ${plural(meusAtendimentos, "chamado em atendimento", "chamados em atendimento")} com você`,
          });
      })(),
    );
  }

  // ---------- Sangrias a conferir (financeiro) ----------
  if (financeiro) {
    tarefas.push(
      (async () => {
        const aConferir = await quantos("Caixa", "sangrias a conferir", () => supabase.from("caixa_sangrias").select("id", { count: "exact", head: true }).eq("situacao", "pendente"));
        if (aConferir)
          out.push({
            id: "sangrias-conferir",
            severidade: "atencao",
            area: "Caixa",
            quantidade: aConferir,
            minha: true,
            href: `/financeiro/sangrias?situacao=pendente&de=${desdeSempre}`,
            titulo: `${aConferir} ${plural(aConferir, "sangria a conferir", "sangrias a conferir")} com o extrato`,
          });
      })(),
    );
  }

  // ---------- Comprovantes de venda: a conferir (financeiro) e com problema (loja) ----------
  if (financeiro && pode("/financeiro/comprovantes")) {
    tarefas.push(
      (async () => {
        const aConferir = await quantos("Caixa", "comprovantes a conferir", () => supabase.from("venda_comprovantes").select("id", { count: "exact", head: true }).eq("situacao", "ativo").eq("conferencia", "pendente"));
        if (aConferir)
          out.push({
            id: "comprovantes-conferir",
            severidade: "atencao",
            area: "Caixa",
            quantidade: aConferir,
            minha: true,
            href: `/financeiro/comprovantes?conferencia=pendente&de=${desdeSempre}`,
            titulo: `${aConferir} ${plural(aConferir, "comprovante de venda a conferir", "comprovantes de venda a conferir")}`,
          });
      })(),
    );
  }
  if (!financeiro && (sessao.papel === "gerente" || sessao.papel === "lider_loja" || sessao.papel === "usuario") && pode("/comprovantes")) {
    tarefas.push(
      (async () => {
        // o RLS deixa contar só os da loja da pessoa
        const comProblema = await quantos("Caixa", "comprovantes com problema", () => supabase.from("venda_comprovantes").select("id", { count: "exact", head: true }).eq("situacao", "ativo").eq("conferencia", "divergente"));
        if (comProblema)
          out.push({
            id: "comprovantes-problema",
            severidade: "alto",
            area: "Caixa",
            quantidade: comProblema,
            minha: true,
            href: `/comprovantes?conferencia=divergente&situacao=ativo&de=${desdeSempre}`,
            titulo: `${comProblema} ${plural(comProblema, "comprovante de venda com problema", "comprovantes de venda com problema")} apontado pelo financeiro`,
            detalhe: "Abra, veja o que falta e anexe o comprovante certo.",
          });
      })(),
    );
  }

  // ---------- DRE do contador que já devia ter chegado (quem importa: admin, financeiro, contador) ----------
  if (pode("/financeiro/dre") && (financeiro || sessao.papel === "contador")) {
    tarefas.push(
      (async () => {
        const [cfg, importacoes] = await Promise.all([
          linhas("DRE", "configuração do lembrete", () => supabase.from("sistema_config").select("valor").eq("chave", CHAVE_LEMBRETE_DRE).maybeSingle()),
          linhas("DRE", "DREs importadas", () => supabase.from("dre_contabil_importacoes").select("empresa, meses")),
        ]);
        if (!cfg || !importacoes) return; // sem os dois não dá para dizer o que falta
        const config = lerLembreteDre(cfg.data?.valor);
        const porEmpresa = new Map<string, string[]>();
        for (const i of importacoes.data ?? []) porEmpresa.set(i.empresa, [...(porEmpresa.get(i.empresa) ?? []), ...i.meses.map((m) => m.slice(0, 7))]);
        for (const [empresa, meses] of porEmpresa) {
          const faltam = mesesAtrasadosDre(meses, hoje, config);
          if (!faltam.length) continue;
          const nomes = faltam.length > 2 ? `${rotuloCompetencia(faltam[0])} a ${rotuloCompetencia(faltam.at(-1)!)}` : faltam.map(rotuloCompetencia).join(" e ");
          out.push({
            id: `dre-${empresa}`,
            severidade: faltam.length > 1 ? "alto" : "atencao",
            area: "DRE",
            quantidade: faltam.length,
            minha: true,
            href: "/financeiro/dre/importar",
            titulo: `DRE de ${nomes} da ${empresa} ainda não importada${faltam.length > 1 ? "s" : ""}`,
            detalhe: `Importe a planilha “DRE POR FILIAIS” que o contador manda (lembrete a partir do dia ${config.dia}).`,
          });
        }
      })(),
    );
  }

  // ---------- Televendas: sangrias lançadas pela equipe (só o responsável do televendas recebe) ----------
  if (pode("/sangrias")) {
    tarefas.push(
      (async () => {
        const r = await linhas("Caixa", "sangrias do televendas", () => supabase.rpc("televendas_sangrias_abertas"));
        const n = Number(r?.data ?? 0);
        if (n)
          out.push({
            id: "televendas-sangrias",
            severidade: "atencao",
            area: "Caixa",
            quantidade: n,
            minha: true,
            href: `/sangrias?situacao=pendente&de=${desdeSempre}`,
            titulo: `${n} ${plural(n, "sangria do televendas", "sangrias do televendas")} a conferir`,
            detalhe: "Lançadas pela equipe do tele: acompanhe até o financeiro conferir com o extrato.",
          });
      })(),
    );
  }

  // ---------- Ponto: ajustes para decidir, pedidos recusados, mês anterior sem fechamento ----------
  tarefas.push(
    (async () => {
      const decide = ["admin", "rh", "gerente"].includes(sessao.papel);
      // o pedido sobre o próprio ponto é outra pessoa que decide, mesmo quando foi alguém da equipe que lançou: não entra na lista dela
      const eu = decide ? await linhas("Ponto", "o seu cadastro de funcionário", () => supabase.from("profiles").select("employee_id").eq("id", sessao.id).maybeSingle()) : null;
      const meuCadastro = eu?.data?.employee_id;
      const deOutros = <Q extends { neq: (c: string, v: string) => Q }>(q: Q) => (meuCadastro ? q.neq("solicitado_por", sessao.id).neq("employee_id", meuCadastro) : q.neq("solicitado_por", sessao.id));
      const [paraDecidir, recusados, justParaDecidir, justRecusadas, leitores] = await Promise.all([
        decide ? quantos("Ponto", "ajustes para decidir", () => deOutros(supabase.from("ponto_ajustes").select("id", { count: "exact", head: true }).eq("status", "pendente"))) : 0,
        quantos("Ponto", "ajustes seus recusados", () => supabase.from("ponto_ajustes").select("id", { count: "exact", head: true }).eq("status", "recusado").eq("solicitado_por", sessao.id).gte("decidido_em", recusadoDesde(agora))),
        decide ? quantos("Ponto", "justificativas para decidir", () => deOutros(supabase.from("ponto_justificativas").select("id", { count: "exact", head: true }).eq("status", "pendente"))) : 0,
        quantos("Ponto", "justificativas suas recusadas", () => supabase.from("ponto_justificativas").select("id", { count: "exact", head: true }).eq("status", "recusado").eq("solicitado_por", sessao.id).gte("decidido_em", recusadoDesde(agora))),
        sessao.papel === "admin" ? linhas("Ponto", "leitores de digital a conferir", () => supabase.rpc("ponto_leitores_lista")) : null,
      ]);
      const aConferir = (leitores?.data ?? []).filter((l) => l.ativo && l.conferido_em === null).length;
      if (aConferir)
        out.push({
          id: "ponto-leitores",
          severidade: "atencao",
          area: "Ponto",
          quantidade: aConferir,
          href: "/ponto/relogio#leitores",
          titulo: `${aConferir} ${plural(aConferir, "computador novo com leitor de digital a conferir", "computadores novos com leitor de digital a conferir")}`,
          detalhe: "Confirme que o computador é da filial ou desative.",
        });
      if (justParaDecidir)
        out.push({
          id: "ponto-justificativas",
          severidade: "alto",
          area: "Ponto",
          quantidade: justParaDecidir,
          minha: true,
          href: "/ponto/justificativas?aba=decidir",
          titulo: `${justParaDecidir} ${plural(justParaDecidir, "justificativa de ponto esperando", "justificativas de ponto esperando")} a sua decisão`,
          detalhe: "Abonar, aceitar sem abonar ou recusar (falta, atraso, saída antecipada).",
        });
      if (justRecusadas)
        out.push({
          id: "ponto-justificativas-recusadas",
          severidade: "info",
          area: "Ponto",
          quantidade: justRecusadas,
          minha: true,
          href: "/ponto/justificativas?aba=minhas&so=recusadas",
          titulo: `${justRecusadas} ${plural(justRecusadas, "justificativa sua foi recusada", "justificativas suas foram recusadas")}`,
          detalhe: "Veja a resposta do gestor.",
        });
      if (paraDecidir)
        out.push({
          id: "ponto-ajustes",
          severidade: "alto",
          area: "Ponto",
          quantidade: paraDecidir,
          minha: true,
          href: "/ponto/ajustes?aba=aprovar",
          titulo: `${paraDecidir} ${plural(paraDecidir, "pedido de ajuste de ponto esperando", "pedidos de ajuste de ponto esperando")} a sua decisão`,
          detalhe: "Aprovar inclui ou corrige a marcação; recusar pede o motivo.",
        });
      if (recusados)
        out.push({
          id: "ponto-recusados",
          severidade: "info",
          area: "Ponto",
          quantidade: recusados,
          minha: true,
          href: "/ponto/ajustes?aba=meus&so=recusados",
          titulo: `${recusados} ${plural(recusados, "pedido seu de ajuste de ponto foi recusado", "pedidos seus de ajuste de ponto foram recusados")}`,
          detalhe: "Veja a resposta do gestor.",
        });
      if ((sessao.papel === "admin" || sessao.papel === "rh") && Number(hoje.slice(8, 10)) >= 5) {
        const aberto = await verificar("Ponto", "fechamento do mês passado", () => pontoAFechar(supabase, compAnterior));
        if (aberto?.falta) {
          const n = aberto.codigos?.length ?? 0;
          const quais = aberto.codigos ? `Falta fechar: ${aberto.codigos.slice(0, 6).join(", ")}${n > 6 ? ` e mais ${n - 6}` : ""}. ` : "";
          out.push({
            id: "ponto-fechamento",
            severidade: "atencao",
            area: "Ponto",
            quantidade: n || 1,
            href: `/ponto/fechamento?mes=${compAnterior}`,
            titulo: `Ponto de ${rotuloCompetencia(compAnterior)} ainda não foi fechado em ${n ? `${n} ${plural(n, "filial", "filiais")}` : "todas as filiais"}`,
            detalhe: `${quais}Confira as inconsistências e feche para lançar o saldo no banco de horas.`,
          });
        }
      }
    })(),
  );

  // ---------- Checklist da loja: o gerente confirma; o coordenador vê quando o gerente não concordou ----------
  if (pode("/coordenacao")) {
    tarefas.push(
      (async () => {
        const [paraConfirmar, contestados] = await Promise.all([
          quantos("Coordenação", "checklists para confirmar", () => checklistsParaMim(supabase.from("coord_checklists").select("id", { count: "exact", head: true }), "confirmar", sessao.id, agora)),
          quantos("Coordenação", "checklists contestados", () => checklistsParaMim(supabase.from("coord_checklists").select("id", { count: "exact", head: true }), "contestados", sessao.id, agora)),
        ]);
        if (paraConfirmar)
          out.push({
            id: "checklist-confirmar",
            severidade: "alto",
            area: "Coordenação",
            quantidade: paraConfirmar,
            minha: true,
            href: linkChecklists("confirmar"),
            titulo: `${paraConfirmar} ${plural(paraConfirmar, "checklist da loja para você confirmar", "checklists da loja para você confirmar")}`,
            detalhe: "Leia a avaliação do coordenador e confirme que recebeu (ou diga com o que não concorda).",
          });
        if (contestados)
          out.push({
            id: "checklist-contestados",
            severidade: "atencao",
            area: "Coordenação",
            quantidade: contestados,
            minha: true,
            href: linkChecklists("contestados"),
            titulo: `${contestados} ${plural(contestados, "gerente não concordou", "gerentes não concordaram")} com o seu checklist (últimos 7 dias)`,
          });
      })(),
    );
  }

  // ---------- Fluxo de caixa: anotações em aberto (são para o Diretor Geral; as que ele mesmo escreveu não contam) ----------
  if (sessao.cargo === "diretor_geral" && pode("/financeiro/fluxo-caixa")) {
    tarefas.push(
      (async () => {
        const abertas = () => supabase.from("fin_fluxo_notas").select("id", { count: "exact", head: true }).is("resolvida_em", null).neq("autor", sessao.id);
        const [total, importantes] = await Promise.all([
          quantos("Fluxo de caixa", "anotações para você", () => abertas()),
          quantos("Fluxo de caixa", "anotações importantes", () => abertas().eq("importante", true)),
        ]);
        if (total)
          out.push({
            id: "fluxo-anotacoes",
            severidade: importantes ? "alto" : "atencao",
            area: "Fluxo de caixa",
            quantidade: total,
            minha: true,
            // a contagem é das duas empresas: sem isso a tela abre só na VARELA
            href: "/financeiro/fluxo-caixa?empresa=TODAS#anotacoes",
            titulo: `${total} ${plural(total, "anotação do fluxo de caixa para você", "anotações do fluxo de caixa para você")}`,
            detalhe: importantes ? `${importantes} ${plural(importantes, "marcada", "marcadas")} como importante` : undefined,
          });
      })(),
    );
  }

  // ---------- Pedidos de acesso (administrador; o próprio pedido é outro administrador que responde) ----------
  if (sessao.papel === "admin" && pode("/configuracoes/acessos")) {
    tarefas.push(
      (async () => {
        const pedidos = await quantos("Acessos", "pedidos de acesso", () => supabase.from("acesso_solicitacoes").select("id", { count: "exact", head: true }).eq("status", "pendente").neq("solicitante", sessao.id));
        if (pedidos)
          out.push({
            id: "acessos-pedidos",
            severidade: "alto",
            area: "Acessos",
            quantidade: pedidos,
            minha: true,
            href: "/configuracoes/acessos",
            titulo: `${pedidos} ${plural(pedidos, "pedido de acesso esperando", "pedidos de acesso esperando")} a sua resposta`,
          });
      })(),
    );
  }

  // ---------- Integrações ----------
  // um incidente por problema (rotina saude-integracoes): a TI vê todos num aviso só; o Financeiro, os que travam o trabalho dele
  if (pode("/configuracoes/saude") || sessao.papel === "financeiro") {
    tarefas.push(
      (async () => {
        const abertos = await linhas("Integrações", "incidentes das integrações", () => supabase.from("integracao_incidentes").select("integracao, nome, estado, motivo").is("normalizado_em", null).order("aberto_em"));
        if (!abertos?.data?.length) return;
        const grave = (estado: string) => estado === "falha" || estado === "indisponivel";
        if (pode("/configuracoes/saude")) {
          const n = abertos.data.length;
          out.push({
            id: "integracoes-incidentes",
            severidade: abertos.data.some((i) => grave(i.estado)) ? "critico" : "alto",
            area: "Integrações",
            quantidade: n,
            href: "/configuracoes/saude#incidentes",
            titulo: `${n} ${plural(n, "integração com problema", "integrações com problema")}`,
            detalhe: abertos.data.map((i) => i.nome).join(", "),
          });
        } else
          for (const i of abertos.data)
            out.push({ id: `integracao-${i.integracao}`, severidade: "alto", area: "Integrações", quantidade: 1, href: telaDaIntegracao(i.integracao), titulo: `${i.nome}: dado parado ou atrasado`, detalhe: i.motivo });
      })(),
    );
  }

  // ---------- Conferência dos dados ----------
  // só o que é grave (número que não bate, login de quem saiu); o resto fica na tela da conferência
  if (sessao.papel === "admin" && pode("/configuracoes/conferencia")) {
    tarefas.push(
      (async () => {
        const itens = await verificar("Conferência", "última conferência dos dados", async () => {
          const ultima = await ultimaConferencia(supabase);
          if (!ultima) throw new Error("ainda não rodou nenhuma vez");
          return ultima.itens;
        });
        // conta que não pôde ser feita não deixa o módulo "em dia"
        if (itens && naoConferidos(itens).length) falhas.push({ area: "Conferência", verificacao: "parte da conferência dos dados" });
        for (const i of graves(itens ?? []))
          out.push({ id: `conferencia-${i.chave}`, severidade: "alto", area: "Conferência", quantidade: i.quantidade ?? 0, href: "/configuracoes/conferencia", titulo: regraDe(i.chave).nome, detalhe: regraDe(i.chave).fazer });
      })(),
    );
  }

  // ---------- Denúncias (só o comitê) ----------
  tarefas.push(
    (async () => {
      const comite = await linhas("Denúncias", "se você é do comitê", () => supabase.from("denuncia_responsaveis").select("user_id").eq("user_id", sessao.id).maybeSingle());
      if (!comite?.data) return;
      const novas = await quantos("Denúncias", "denúncias novas", () => supabase.from("denuncias").select("id", { count: "exact", head: true }).eq("status", "recebida"));
      if (novas)
        out.push({
          id: "denuncias-novas",
          severidade: "alto",
          area: "Denúncias",
          quantidade: novas,
          minha: true,
          href: "/denuncias/recebidas",
          titulo: `${novas} ${plural(novas, "denúncia nova", "denúncias novas")} para o comitê analisar`,
        });
    })(),
  );

  await Promise.all(tarefas);
  return montarCentral({ itens: out, falhas, modulos: modulosMonitorados(sessao), verificadas });
}
