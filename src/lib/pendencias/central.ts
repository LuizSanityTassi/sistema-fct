// Central de pendências: tipos e a conta que decide o estado de cada módulo. Módulo puro (servidor e navegador).
// Falha de consulta não é ausência de pendência: a verificação que falhou fica anotada em `falhas`, e o módulo dela nunca
// aparece como "em dia".

export type Severidade = "critico" | "alto" | "atencao" | "info";
export type AreaPendencia = "Caixa" | "DDA x Trier" | "DRE" | "Folha" | "RH" | "Ponto" | "Chamados" | "Denúncias" | "Acessos" | "Coordenação" | "Alvarás" | "Fluxo de caixa" | "Integrações" | "Conferência";

export type Pendencia = {
  id: string;
  severidade: Severidade;
  area: AreaPendencia;
  titulo: string;
  detalhe?: string;
  quantidade: number;
  href: string;
  /** Depende de uma ação da própria pessoa (é dela, não só do setor). */
  minha?: boolean;
  /** Tem data: já passou do prazo ou está para vencer (separa o "Vencendo" na central de prioridades). */
  prazo?: "vencido" | "vencendo";
  /** De quantos em aberto a quantidade faz parte, quando isso diz alguma coisa. */
  total?: number;
};

export const ORDEM_SEVERIDADE: Severidade[] = ["critico", "alto", "atencao", "info"];

/** Uma verificação que não deu para fazer: o que ela contaria, em palavras de quem usa a tela. */
export type Falha = { area: AreaPendencia; verificacao: string };

/** "nao_verificado": nenhuma pendência encontrada, mas alguma verificação do módulo falhou. */
export type EstadoModulo = "em_dia" | "com_pendencias" | "nao_verificado";
export type ModuloCentral = { area: AreaPendencia; href: string; estado: EstadoModulo; falhas: string[] };

/**
 * sem_pendencias  tudo verificado, nada a fazer
 * com_pendencias  tudo verificado, há o que fazer
 * parcial         parte das verificações falhou: o que aparece pode estar incompleto
 * erro            nenhuma verificação deu certo
 */
export type EstadoCentral = "sem_pendencias" | "com_pendencias" | "parcial" | "erro";
export type CentralPendencias = { itens: Pendencia[]; modulos: ModuloCentral[]; falhas: Falha[]; estado: EstadoCentral };

export function montarCentral({ itens, falhas, modulos, verificadas }: { itens: Pendencia[]; falhas: Falha[]; modulos: { area: AreaPendencia; href: string }[]; verificadas: number }): CentralPendencias {
  const ordenados = [...itens].sort((a, b) => ORDEM_SEVERIDADE.indexOf(a.severidade) - ORDEM_SEVERIDADE.indexOf(b.severidade) || Number(!!b.minha) - Number(!!a.minha) || b.quantidade - a.quantidade);
  return {
    itens: ordenados,
    falhas,
    modulos: modulos.map((m) => {
      const falhou = falhas.filter((f) => f.area === m.area).map((f) => f.verificacao);
      return { ...m, falhas: falhou, estado: itens.some((p) => p.area === m.area) ? "com_pendencias" : falhou.length ? "nao_verificado" : "em_dia" };
    }),
    estado: falhas.length ? (verificadas > 0 ? "parcial" : "erro") : itens.length ? "com_pendencias" : "sem_pendencias",
  };
}

const lista = new Intl.ListFormat("pt-BR", { type: "conjunction" });

/** "Caixa e Ponto": os módulos com alguma verificação que falhou. */
export const areasComFalha = (falhas: Falha[]) => [...new Set(falhas.map((f) => f.area))];
export const textoAreasComFalha = (falhas: Falha[]) => lista.format(areasComFalha(falhas));
/** "Caixa (quebras para decidir, erros da coleta) e Ponto (ajustes para decidir)". */
export const textoFalhas = (falhas: Falha[]) =>
  lista.format(areasComFalha(falhas).map((area) => `${area} (${falhas.filter((f) => f.area === area).map((f) => f.verificacao).join(", ")})`));
