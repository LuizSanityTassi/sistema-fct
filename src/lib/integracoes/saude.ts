// Saúde das integrações: a regra que decide o estado de cada uma. Módulo puro. A tela e a rotina que abre incidente usam esta mesma
// conta. Robô que terminou sem erro só está bem se o dado chegou; sem informação, a situação é desconhecida, nunca "funcionando".
import { ROTINAS, type AreaIntegracao, type DefinicaoRotina, type Rotina } from "@/lib/robos/rotinas";
import type { Tom } from "@/lib/tons";
import { diaBrasil, hojeBrasil, somarDias } from "@/lib/validacao/datas";
import { proximaRodada, rodadaPrevista } from "./agenda";

export const ESTADOS = {
  funcionando: { rotulo: "Funcionando normalmente", tom: "sucesso" },
  processando: { rotulo: "Processando", tom: "info" },
  aguardando_dados: { rotulo: "Aguardando dados", tom: "info" },
  dados_desatualizados: { rotulo: "Dados desatualizados", tom: "atencao" },
  execucao_parcial: { rotulo: "Execução parcial", tom: "atencao" },
  falha: { rotulo: "Falha de processamento", tom: "perigo" },
  indisponivel: { rotulo: "Integração indisponível", tom: "perigo" },
  desativada: { rotulo: "Integração desativada", tom: "neutro" },
  desconhecida: { rotulo: "Situação desconhecida", tom: "neutro" },
} as const satisfies Record<string, { rotulo: string; tom: Tom }>;
export type EstadoIntegracao = keyof typeof ESTADOS;
export const ehEstado = (v: string): v is EstadoIntegracao => Object.hasOwn(ESTADOS, v);

export const AREA_ROTULO: Record<AreaIntegracao, string> = { ti: "TI", financeiro: "TI e Financeiro", compras: "TI e Compras", comercial: "TI e Comercial" };

export type LinhaSaude = {
  rotina: string;
  ultima_em: string;
  ultima_situacao: string;
  ultimo_resumo: string | null;
  ultimo_sucesso_em: string | null;
  falhas_seguidas: number;
  rodadas_7d: number;
  falhas_7d: number;
};
type Registros = { processados: number; erros: number };
/** O que integracoes_sinais() devolve (migração 0375). */
export type Sinais = {
  retornos: { nome: string; ultimo: string | null; pelo_agente: string | null; arquivos_30d: number }[];
  agente: { ativos: number; ultimo_contato: string | null; recusados_7d: number };
  whatsapp: { configurado: boolean; ultimo_contato: string | null; conectado: boolean; parados: number };
  dados: Partial<Record<string, string | null>>;
  ultimas: Partial<Record<string, { motivo: string | null; registros: Registros | null }>>;
  feriados: string[];
};

export type Integracao = {
  id: string;
  nome: string;
  sistema: string;
  /** Empresa ou faixa de filiais. null: vale para todas. */
  empresa: string | null;
  area: AreaIntegracao;
  faz: string;
  quando: string;
  estado: EstadoIntegracao;
  motivo: string;
  /** O que fazer. null quando não há o que resolver. */
  orientacao: string | null;
  ultimoContato: string | null;
  ultimaTentativa: string | null;
  ultimoSucesso: string | null;
  ultimoDado: string | null;
  proxima: string | null;
  registros: Registros | null;
  falhasSeguidas: number;
  rodadas7d: number | null;
  falhas7d: number | null;
  tela: string;
  rotina: Rotina | null;
  /** Vira incidente. Robô que roda a cada poucos minutos só depois de falhar algumas vezes seguidas. */
  problema: boolean;
};

const HORA = 3_600_000;
/** Folga entre a hora marcada e o registro da rodada. */
const FOLGA_MS = 30 * 60_000;
/** Falhas seguidas até virar incidente: quem roda várias vezes por hora costuma se acertar sozinho na rodada seguinte. */
const FALHAS_FREQUENTE = 3;
/** Dias úteis inteiros sem retorno do banco. Um pode ser dia sem boleto novo; dois já é parada. */
export const DIAS_UTEIS_SEM_RETORNO = 2;

const horas = (desde: string, agora: Date) => (agora.getTime() - Date.parse(desde)) / HORA;
const quandoFoi = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)).replace(",", " às");
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Dias úteis inteiros entre o último dado e hoje, sem contar nenhum dos dois. Sábado, domingo e feriado nacional não contam. */
export function diasUteisSem(ultimo: string, agora: Date, feriados: readonly string[] = []): number {
  const hoje = hojeBrasil(agora);
  let n = 0;
  for (let d = somarDias(diaBrasil(ultimo), 1); d < hoje; d = somarDias(d, 1)) {
    const semana = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (semana !== 0 && semana !== 6 && !feriados.includes(d)) n++;
  }
  return n;
}

type Avaliacao = { estado: EstadoIntegracao; motivo: string; orientacao: string | null };

const COMO_RESOLVER: Record<DefinicaoRotina["sistema"], string> = {
  Trier: "Confira se o Trier abre no navegador e se o usuário do robô ainda entra (Administração → Integrações).",
  Omie: "Confira as chaves da Omie em Administração → Integrações e se a Omie está no ar.",
  Itaú: "Confira o Itaú Mailbox e o agente no computador que recebe os retornos.",
  Click: "Confira o usuário do Click em Administração → Integrações.",
  Bunker: "Confira a chave do Bunker em Administração → Integrações.",
  Portal: "Abra o histórico abaixo e veja o motivo; se repetir, chame a TI.",
};

/** Estado de um robô. `linha` ausente: nenhuma rodada registrada. */
export function avaliarRotina(def: DefinicaoRotina, linha: LinhaSaude | undefined, ultima: Sinais["ultimas"][string], dado: string | null, agora: Date): Avaliacao {
  const resolver = COMO_RESOLVER[def.sistema];
  if (!linha) {
    if (def.podeParar) return { estado: "desativada", motivo: "Sem rodada registrada nos últimos 60 dias.", orientacao: null };
    if (dado && horas(dado, agora) <= (def.maximoDadoHoras ?? def.maximoHoras)) return { estado: "funcionando", motivo: `O dado chegou em ${quandoFoi(dado)}. O registro das rodadas ainda vai começar.`, orientacao: null };
    return { estado: "desconhecida", motivo: "Ainda não há rodada registrada, então não dá para dizer se está funcionando.", orientacao: "Espere o próximo horário previsto. Se continuar assim, chame a TI." };
  }
  // quem roda a cada poucos minutos está quase sempre no meio de uma rodada: isso não pode esconder que as anteriores falharam
  if (linha.ultima_situacao === "rodando" && linha.falhas_seguidas >= FALHAS_FREQUENTE)
    return { estado: "falha", motivo: `Não deu certo nas últimas ${linha.falhas_seguidas} rodadas. Está tentando de novo desde ${quandoFoi(linha.ultima_em)}.`, orientacao: `Veja o motivo no histórico. ${resolver}` };
  if (linha.ultima_situacao === "rodando") return { estado: "processando", motivo: `Começou em ${quandoFoi(linha.ultima_em)}.`, orientacao: null };
  if (ultima?.motivo === "desligada") return { estado: "desativada", motivo: linha.ultimo_resumo ?? "Desligada.", orientacao: "Se era para funcionar, cadastre o acesso em Administração → Integrações." };

  const prevista = rodadaPrevista(def.agenda, new Date(agora.getTime() - FOLGA_MS));
  if (prevista && Date.parse(linha.ultima_em) < prevista.getTime() - 2 * 60_000) {
    if (def.podeParar) return { estado: "desativada", motivo: `Parou de rodar em ${quandoFoi(linha.ultima_em)}: acabou o que tinha para buscar ou foi desligada.`, orientacao: null };
    return { estado: "indisponivel", motivo: `A rodada de ${quandoFoi(prevista.toISOString())} não aconteceu. A última foi em ${quandoFoi(linha.ultima_em)}.`, orientacao: "O robô nem chegou a começar: a TI deve conferir os agendamentos na Vercel e no Supabase." };
  }
  const resumo = linha.ultimo_resumo ?? "Sem detalhe registrado.";
  if (linha.ultima_situacao === "erro") return { estado: "falha", motivo: resumo, orientacao: resolver };
  if (linha.ultima_situacao === "parcial") {
    if (ultima?.motivo === "aguardando") return { estado: "aguardando_dados", motivo: resumo, orientacao: "O robô está rodando, mas depende de um arquivo que não chegou. Veja o retorno do banco." };
    return { estado: "execucao_parcial", motivo: resumo, orientacao: "O que faltou volta na próxima rodada. Se repetir, veja o motivo no histórico." };
  }
  if (!linha.ultimo_sucesso_em || horas(linha.ultimo_sucesso_em, agora) > def.maximoHoras) return { estado: "dados_desatualizados", motivo: `A última rodada certa foi ${linha.ultimo_sucesso_em ? `em ${quandoFoi(linha.ultimo_sucesso_em)}` : "há mais de 60 dias"}.`, orientacao: resolver };
  if (def.maximoDadoHoras && dado && horas(dado, agora) > def.maximoDadoHoras) return { estado: "dados_desatualizados", motivo: `O robô terminou sem erro, mas o último dado gravado é de ${quandoFoi(dado)}.`, orientacao: resolver };
  return { estado: "funcionando", motivo: resumo, orientacao: null };
}

/** Estado do retorno do banco de uma faixa de filiais. */
export function avaliarRetorno(r: Sinais["retornos"][number], agora: Date, feriados: readonly string[]): Avaliacao {
  const mao = "Enquanto isso, suba o DDA em Conciliação → Arquivos.";
  if (!r.ultimo) return { estado: "aguardando_dados", motivo: "Nenhum retorno do banco destas filiais no sistema.", orientacao: `Confira o Itaú Mailbox desta empresa. ${mao}` };
  const parado = diasUteisSem(r.ultimo, agora, feriados);
  const ultimo = `O último retorno chegou em ${quandoFoi(r.ultimo)}`;
  if (parado >= DIAS_UTEIS_SEM_RETORNO) return { estado: "dados_desatualizados", motivo: `${ultimo}: ${plural(parado, "dia útil inteiro", "dias úteis inteiros")} sem arquivo novo.`, orientacao: `Confira o Itaú Mailbox desta empresa no computador que recebe os retornos. ${mao}` };
  if (parado) return { estado: "aguardando_dados", motivo: `${ultimo}. Ontem não veio arquivo, o que pode ser só dia sem boleto novo.`, orientacao: null };
  return { estado: "funcionando", motivo: `${ultimo}${r.pelo_agente === r.ultimo ? "" : ", enviado à mão"}.`, orientacao: null };
}

export function avaliarAgente(a: Sinais["agente"], agora: Date, feriados: readonly string[]): Avaliacao {
  if (!a.ativos) return { estado: "desativada", motivo: "Nenhuma chave de agente ativa.", orientacao: "Crie a chave em Automações → Robôs e agente." };
  if (!a.ultimo_contato) return { estado: "aguardando_dados", motivo: "A chave foi criada, mas o agente nunca falou com o portal.", orientacao: "Instale o agente no computador que recebe os retornos." };
  const parado = diasUteisSem(a.ultimo_contato, agora, feriados);
  const ultimo = `O último contato foi em ${quandoFoi(a.ultimo_contato)}`;
  if (parado >= DIAS_UTEIS_SEM_RETORNO)
    return {
      estado: "indisponivel",
      motivo: `${ultimo}. O agente só fala com o portal quando chega arquivo, então o defeito pode estar no computador, no agente ou no Itaú Mailbox.`,
      orientacao: "No computador que recebe os retornos: veja se ele está ligado, se o Itaú Mailbox baixa os arquivos sem erro e se a tarefa do agente está ativa.",
    };
  if (a.recusados_7d) return { estado: "execucao_parcial", motivo: `${plural(a.recusados_7d, "arquivo não pôde", "arquivos não puderam")} ser lido nos últimos 7 dias.`, orientacao: "Veja os arquivos recusados em Automações → Robôs e agente." };
  return { estado: "funcionando", motivo: `${ultimo}.`, orientacao: null };
}

export function avaliarWhatsapp(w: Sinais["whatsapp"], agora: Date): Avaliacao {
  if (!w.configurado) return { estado: "desativada", motivo: "O WhatsApp dos chamados ainda não foi ligado.", orientacao: null };
  if (!w.ultimo_contato) return { estado: "aguardando_dados", motivo: "A chave foi criada, mas o agente nunca falou com o portal.", orientacao: "Abra o agente do WhatsApp no computador do escritório." };
  if (horas(w.ultimo_contato, agora) > 1) return { estado: "indisponivel", motivo: `O agente não fala com o portal desde ${quandoFoi(w.ultimo_contato)}.`, orientacao: "Veja se o computador do escritório está ligado e com o agente do WhatsApp aberto." };
  if (!w.conectado) return { estado: "indisponivel", motivo: "O agente está no ar, mas o número não está conectado ao WhatsApp.", orientacao: "Leia o QR code de novo na tela do agente." };
  if (w.parados) return { estado: "execucao_parcial", motivo: `${plural(w.parados, "mensagem espera", "mensagens esperam")} envio há mais de 1 hora.`, orientacao: "Confira se cada setor tem o grupo escolhido e se o número participa dele." };
  return { estado: "funcionando", motivo: `O agente falou com o portal em ${quandoFoi(w.ultimo_contato)}.`, orientacao: null };
}

const RUINS: readonly EstadoIntegracao[] = ["dados_desatualizados", "execucao_parcial", "falha", "indisponivel"];
/** Só estes encerram um incidente: "processando" ou "aguardando" não provam que voltou. */
export const encerraIncidente = (e: EstadoIntegracao) => e === "funcionando" || e === "desativada";

/** Várias rodadas por hora? */
const frequente = (def: DefinicaoRotina) => def.agenda.some((h) => /^\*\/\d+ /.test(h));

export function montarSaude(linhas: LinhaSaude[], sinais: Sinais, agora: Date): Integracao[] {
  const externas = (o: Pick<Integracao, "id" | "nome" | "sistema" | "empresa" | "area" | "faz" | "quando" | "ultimoContato" | "ultimoDado" | "registros" | "tela">, a: Avaliacao): Integracao => ({
    ...o, ...a, ultimaTentativa: null, ultimoSucesso: null, proxima: null, falhasSeguidas: 0, rodadas7d: null, falhas7d: null, rotina: null, problema: RUINS.includes(a.estado),
  });
  const { agente, whatsapp, feriados } = sinais;
  return [
    externas(
      { id: "agente-itau", nome: "Itaú Mailbox e agente de coleta", sistema: "Itaú", empresa: null, area: "financeiro", faz: "Traz do banco os retornos com os boletos e manda para o portal.", quando: "Quando o banco libera arquivo, em dia útil", ultimoContato: agente.ultimo_contato, ultimoDado: null, registros: null, tela: "/conciliacao/robos" },
      avaliarAgente(agente, agora, feriados),
    ),
    ...sinais.retornos.map((r) =>
      externas(
        { id: `retorno:${r.nome.toLowerCase()}`, nome: `Retorno do banco (DDA): ${r.nome}`, sistema: "Itaú", empresa: r.nome, area: "financeiro", faz: "Boletos registrados no banco, pelo agente ou enviados à mão.", quando: "Todo dia útil", ultimoContato: r.pelo_agente, ultimoDado: r.ultimo, registros: null, tela: "/conciliacao/arquivos" },
        avaliarRetorno(r, agora, feriados),
      ),
    ),
    ...(Object.entries(ROTINAS) as [Rotina, DefinicaoRotina][]).map(([rotina, def]): Integracao => {
      const linha = linhas.find((l) => l.rotina === rotina);
      const dado = sinais.dados[rotina] ?? null;
      const a = avaliarRotina(def, linha, sinais.ultimas[rotina], dado, agora);
      const falhasSeguidas = linha?.falhas_seguidas ?? 0;
      const espera = (a.estado === "falha" || a.estado === "execucao_parcial") && falhasSeguidas < (frequente(def) ? FALHAS_FREQUENTE : a.estado === "falha" ? 1 : 2);
      return {
        id: rotina, nome: def.nome, sistema: def.sistema, empresa: null, area: def.area, faz: def.faz, quando: def.quando, ...a,
        ultimoContato: null, ultimaTentativa: linha?.ultima_em ?? null, ultimoSucesso: linha?.ultimo_sucesso_em ?? null, ultimoDado: dado,
        proxima: a.estado === "desativada" ? null : (proximaRodada(def.agenda, agora)?.toISOString() ?? null),
        registros: sinais.ultimas[rotina]?.registros ?? null, falhasSeguidas, rodadas7d: linha?.rodadas_7d ?? 0, falhas7d: linha?.falhas_7d ?? 0, tela: def.tela, rotina,
        problema: RUINS.includes(a.estado) && !espera,
      };
    }),
    externas(
      { id: "whatsapp", nome: "WhatsApp dos chamados", sistema: "WhatsApp", empresa: null, area: "ti", faz: "Avisa no grupo do setor quando abre um chamado.", quando: "O tempo todo", ultimoContato: whatsapp.ultimo_contato, ultimoDado: null, registros: null, tela: "/chamados" },
      avaliarWhatsapp(whatsapp, agora),
    ),
  ];
}

/** Para onde o incidente leva quem não abre a tela de saúde. */
export const telaDaIntegracao = (id: string) => (Object.hasOwn(ROTINAS, id) ? ROTINAS[id as Rotina].tela : id.startsWith("retorno:") ? "/conciliacao/arquivos" : "/conciliacao/robos");

/** Quanto durou (ou dura): "3 dias", "5 h", "20 min". */
export function duracao(de: string, ate: Date) {
  const min = Math.max(0, Math.round((ate.getTime() - Date.parse(de)) / 60_000));
  return min >= 48 * 60 ? `${Math.floor(min / 1440)} dias` : min >= 60 ? `${Math.floor(min / 60)} h` : `${min} min`;
}
