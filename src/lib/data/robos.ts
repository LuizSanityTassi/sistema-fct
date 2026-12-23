import { lerUltimaAutomatica } from "@/lib/conciliacao/automatica";
import { CONFIG_TRIER_PADRAO, type ConfigTrier } from "@/lib/conciliacao/trier-robo";
import { credenciaisTrier } from "@/lib/integracoes/segredos";
import { createClient } from "@/lib/supabase/server";
import { diasAtras, instanteBrasil } from "@/lib/validacao/datas";
import { obterConfig } from "./conciliacao";
import { criarLeitor, dados, lerTudo } from "./consulta";

export const DIAS_DIARIO = 60;

/**
 * Tudo o que a tela Robôs e agente mostra. Leitura que falha volta null e vai para `falhas`: "não consegui consultar os
 * arquivos recebidos" é diferente de "não chegou arquivo nenhum".
 */
export async function carregarRobos({ admin, agora = new Date() }: { admin: boolean; agora?: Date }) {
  const supabase = await createClient();
  const { falhas, ler } = criarLeitor("robos");
  const desde = instanteBrasil(diasAtras(DIAS_DIARIO, agora));

  const [config, buscas, recebidos, recusados, credenciais, ultima, agentes, diario] = await Promise.all([
    ler("o período padrão da busca", () => obterConfig<ConfigTrier>("trier", CONFIG_TRIER_PADRAO)),
    ler("as últimas buscas no Trier", () =>
      dados(supabase.from("conc_arquivos").select("id, nome, enviado_em, meta, quem:profiles!conc_arquivos_enviado_por_fkey(nome)").eq("origem", "robo_trier").order("enviado_em", { ascending: false }).limit(5)),
    ),
    ler("os últimos arquivos do agente", () => dados(supabase.from("conc_arquivos").select("id, nome, enviado_em, meta").eq("origem", "agente").order("enviado_em", { ascending: false }).limit(5))),
    // arquivos que o sistema não conseguiu ler (só o administrador enxerga; o agente não manda esses de novo)
    ler("os arquivos recusados", () => dados(supabase.from("integracao_diagnosticos").select("id, criado_em, resumo").eq("sistema", "agente").order("criado_em", { ascending: false }).limit(5))),
    ler("o acesso do robô ao Trier", async () => {
      const c = await credenciaisTrier(supabase);
      if (c.erro) throw new Error(c.erro);
      return c;
    }),
    // aqui null também quer dizer "nunca rodou": o que separa os dois casos é o resultado vir embrulhado
    ler("a última conciliação automática", async () => ({ resultado: await lerUltimaAutomatica(supabase) })),
    ler("as chaves dos agentes", async () =>
      admin ? dados(supabase.from("conc_agentes").select("id, nome, criado_em, revogado_em, ultimo_uso, uploads, criador:profiles(nome)").order("criado_em", { ascending: false })) : [],
    ),
    ler("os retornos recebidos por dia", () =>
      lerTudo((de, ate) => supabase.from("conc_arquivos").select("id, nome, enviado_em, meta").eq("origem", "agente").gte("enviado_em", desde).order("enviado_em", { ascending: false }).order("id").range(de, ate)),
    ),
  ]);

  return { agora, falhas, config, buscas, recebidos, recusados, credenciais, ultima, agentes, diario };
}
export type DadosRobos = Awaited<ReturnType<typeof carregarRobos>>;
