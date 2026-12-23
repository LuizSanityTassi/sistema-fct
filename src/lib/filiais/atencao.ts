// O que precisa de atenção na loja, para o começo da ficha da filial. Módulo puro: recebe o que a tela já leu e devolve a lista, do
// mais grave para o menos grave, com o endereço de onde se resolve. Número nulo = não consultado ou a consulta falhou: não vira
// item nem "em dia" (a tela diz à parte o que não deu para consultar).
import { linkPendencias, janelaAVencer } from "@/lib/conciliacao/pendencias-link";
import { linkChamados, naSituacao, type LinhaChamado } from "@/lib/chamados/situacoes";
import { limiteGarantiaVencendo } from "@/lib/ti/rotulos";

export type ItemAtencao = { chave: string; tom: "perigo" | "alerta" | "atencao"; texto: string; href: string };

export type DadosAtencao = {
  filialId: string;
  hoje: string;
  /** Número da loja no Trier (o filtro das pendências do DDA). */
  filialTrier: number | null;
  documentos: { vencidos: number; semDocumento: number; vencendo: number } | null;
  aso: { vencido: number; sem_aso: number } | null;
  quebrasAbertas: number | null;
  /** Pendências do DDA que vencem de hoje até daqui a 3 dias. */
  ddaAVencer: number | null;
  chamados: (LinhaChamado & { prioridade: string })[] | null;
  garantias: (string | null)[] | null;
  ajustesPonto: number | null;
  checklistsAguardando: number | null;
};

const ORDEM = { perigo: 0, alerta: 1, atencao: 2 } as const;
const frase = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function itensDeAtencao(d: DadosAtencao, agora = Date.now()): ItemAtencao[] {
  const aba = (a: string) => `/filiais/${d.filialId}?aba=${a}`;
  const itens: ItemAtencao[] = [];
  const por = (chave: string, n: number | null | undefined, tom: ItemAtencao["tom"], um: string, varios: string, href: string) => {
    if (n) itens.push({ chave, tom, texto: frase(n, um, varios), href });
  };

  const criticos = d.chamados?.filter((c) => c.prioridade === "critica").length;
  const estourados = d.chamados?.filter((c) => naSituacao("sla_estourado", c, agora)).length;
  por("chamado_critico", criticos, "perigo", "chamado crítico aberto", "chamados críticos abertos", linkChamados({ prioridade: "critica", filial: d.filialId }));
  por("chamado_prazo", estourados, "alerta", "chamado sem a primeira resposta no prazo", "chamados sem a primeira resposta no prazo", linkChamados({ situacao: "sla_estourado", filial: d.filialId }));

  por("doc_vencido", d.documentos?.vencidos, "perigo", "alvará ou licença vencido", "alvarás ou licenças vencidos", aba("documentos"));
  por("doc_falta", d.documentos?.semDocumento, "alerta", "alvará ou licença falta ou está desatualizado", "alvarás ou licenças faltam ou estão desatualizados", aba("documentos"));
  por("doc_vencendo", d.documentos?.vencendo, "atencao", "alvará ou licença para renovar", "alvarás ou licenças para renovar", aba("documentos"));

  por("aso_vencido", d.aso?.vencido, "perigo", "funcionário com ASO vencido", "funcionários com ASO vencido", aba("pessoas"));
  por("aso_falta", d.aso?.sem_aso, "alerta", "funcionário sem ASO registrado", "funcionários sem ASO registrado", aba("pessoas"));

  const { de, ate } = janelaAVencer(agora);
  por(
    "dda",
    d.ddaAVencer,
    "alerta",
    "pendência do DDA vence em até 3 dias",
    "pendências do DDA vencem em até 3 dias",
    d.filialTrier === null ? aba("financeiro") : linkPendencias({ filial: d.filialTrier, ordem: "vencimento", vencimento: { de, ate } }),
  );
  por("quebra", d.quebrasAbertas, "atencao", "quebra de caixa em aberto nos últimos 30 dias", "quebras de caixa em aberto nos últimos 30 dias", aba("caixa"));
  por("ponto", d.ajustesPonto, "atencao", "ajuste de ponto espera decisão", "ajustes de ponto esperam decisão", aba("ponto"));
  por("checklist", d.checklistsAguardando, "atencao", "checklist da coordenação espera o gerente", "checklists da coordenação esperam o gerente", `/coordenacao?filial=${d.filialId}&situacao=aguardando`);

  const limite = limiteGarantiaVencendo(d.hoje);
  por("garantia", d.garantias?.filter((g) => g && g >= d.hoje && g <= limite).length, "atencao", "equipamento com a garantia acabando", "equipamentos com a garantia acabando", aba("ti"));

  return itens.sort((a, b) => ORDEM[a.tom] - ORDEM[b.tom]);
}
