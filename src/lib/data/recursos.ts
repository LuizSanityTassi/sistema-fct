import { cache } from "react";
import { dados, FUNCAO_NAO_EXISTE, lerTudo, mensagemDoErro } from "@/lib/data/consulta";
import { chaveDoRecurso, CHAVES_RECURSOS, ehRecurso, ehSituacao, lerValorRecurso, RECURSOS, type Recurso, type SituacaoRecurso } from "@/lib/recursos";
import { createClient } from "@/lib/supabase/server";

/**
 * Recursos ligados em Administração → Recursos. Sem resposta do banco (ou antes da migração 0232) o sistema segue como se todos
 * estivessem desligados, que é o comportamento de sempre; a falha fica no log do servidor.
 */
export const recursosLigados = cache(async (): Promise<ReadonlySet<Recurso>> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("recursos_ligados");
  if (error && error.code !== FUNCAO_NAO_EXISTE) console.error("[recursos] não deu para ler:", mensagemDoErro(error));
  return new Set((data ?? []).filter(ehRecurso));
});

export const recursoLigado = async (r: Recurso) => (await recursosLigados()).has(r);

/** Situação de um recurso com as filiais em teste. Só quem lê sistema_config (administrador) recebe a resposta certa. */
export async function estadoDoRecurso(r: Recurso) {
  const supabase = await createClient();
  const linha = await dados(supabase.from("sistema_config").select("valor").eq("chave", chaveDoRecurso(r)).maybeSingle());
  return lerValorRecurso(linha?.valor);
}

export type MudancaRecurso = { quando: string; quem: string; situacao: SituacaoRecurso; filiais: string[]; aprovadoPor: string | null; motivo: string | null };
export type RecursoCompleto = { recurso: Recurso; situacao: SituacaoRecurso; filiais: string[]; alteradoEm: string | null; historico: MudancaRecurso[] };

const texto = (v: unknown) => (typeof v === "string" && v ? v : null);

/** Tudo o que a tela de recursos mostra: situação, filiais em teste, última alteração e histórico (administrador). */
export async function carregarRecursos(): Promise<RecursoCompleto[]> {
  const supabase = await createClient();
  const [configs, trilha] = await Promise.all([
    dados(supabase.from("sistema_config").select("chave, valor, atualizado_em").in("chave", CHAVES_RECURSOS.map(chaveDoRecurso))),
    lerTudo((de, ate) =>
      supabase
        .from("audit_logs")
        .select("id, created_at, valor_novo, autor_nome, usuario:profiles(nome)")
        .eq("entidade", "sistema_config")
        .not("valor_novo->>recurso", "is", null)
        .order("created_at", { ascending: false })
        .order("id")
        .range(de, ate),
    ),
  ]);
  return CHAVES_RECURSOS.map((recurso) => {
    const config = configs.find((c) => c.chave === chaveDoRecurso(recurso));
    const historico = trilha.flatMap((t) => {
      const v = t.valor_novo;
      if (!v || typeof v !== "object" || Array.isArray(v)) return [];
      // antes da chave, a trilha guardava só o nome do recurso
      if (v.chave ? v.chave !== recurso : v.recurso !== RECURSOS[recurso].nome) return [];
      const filiais = Array.isArray(v.filiais) ? v.filiais.filter((f): f is string => typeof f === "string") : [];
      const situacao = ehSituacao(v.situacao) ? v.situacao : v.ligado ? ("ligado" as const) : ("desligado" as const);
      return [{ quando: t.created_at, quem: t.usuario?.nome ?? t.autor_nome ?? "usuário excluído", situacao, filiais, aprovadoPor: texto(v.aprovado_por), motivo: texto(v.motivo) }];
    });
    return { recurso, ...lerValorRecurso(config?.valor), alteradoEm: config?.atualizado_em ?? null, historico };
  });
}
