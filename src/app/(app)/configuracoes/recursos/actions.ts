"use server";

import { revalidatePath } from "next/cache";
import type { ResultadoAcao } from "@/components/layout/confirmar-acao";
import { FORA_DA_AUDITORIA, registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { dados, mensagemDoErro } from "@/lib/data/consulta";
import { chaveDoRecurso, ehRecurso, ehSituacao, lerValorRecurso, RECURSOS, ROTULO_SITUACAO } from "@/lib/recursos";
import { createClient } from "@/lib/supabase/server";

const NAO_SALVOU = "Não foi possível salvar. Tente de novo.";
const textoCurto = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim().slice(0, 500) : "");

/** Liga, desliga ou põe um recurso em teste em algumas filiais. Só administrador (o banco confere de novo). */
export async function mudarRecurso(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoPara("/configuracoes/recursos", ["admin"]);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const [recurso, situacao] = [fd.get("recurso"), fd.get("situacao")];
  if (!ehRecurso(recurso) || !ehSituacao(situacao)) return { erro: "Escolha como o recurso deve ficar." };
  const def = RECURSOS[recurso];
  if (situacao === "teste" && !def.porFilial) return { erro: "Este recurso vale para todas as filiais de uma vez: não dá para testar em algumas." };
  const escolhidas = situacao === "teste" ? [...new Set(fd.getAll("filial").filter((f): f is string => typeof f === "string"))] : [];
  if (situacao === "teste" && !escolhidas.length) return { erro: "Escolha ao menos uma filial para o teste." };
  const [aprovadoPor, motivo] = [textoCurto(fd.get("aprovado_por")), textoCurto(fd.get("motivo"))];
  if (def.aprovacao && (!aprovadoPor || !motivo)) return { erro: `Este recurso muda uma regra: diga quem do ${def.aprovacao} aprovou e o motivo.` };

  const supabase = await createClient();
  const chave = chaveDoRecurso(recurso);
  try {
    const [atual, lojas] = await Promise.all([
      dados(supabase.from("sistema_config").select("valor").eq("chave", chave).maybeSingle()),
      dados(supabase.from("branches").select("id, codigo").order("codigo")),
    ]);
    const antes = lerValorRecurso(atual?.valor);
    if (fd.get("visto") !== antes.situacao) return { erro: `Outra pessoa mudou este recurso: agora está “${ROTULO_SITUACAO[antes.situacao]}”. Atualize a página.` };
    if (escolhidas.some((id) => !lojas.some((l) => l.id === id))) return { erro: "Filial não encontrada. Atualize a página." };
    const codigos = (ids: string[]) => lojas.filter((l) => ids.includes(l.id)).map((l) => l.codigo);
    if (antes.situacao === situacao && codigos(antes.filiais).join() === codigos(escolhidas).join()) return { erro: "O recurso já está assim." };

    await dados(
      supabase
        .from("sistema_config")
        .upsert({ chave, valor: { ligado: situacao === "ligado", ...(situacao === "teste" ? { filiais: escolhidas } : {}) }, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() }),
    );
    const registrou = await registrarAuditoria(supabase, {
      userId: sessao.id,
      acao: "editar",
      entidade: "sistema_config",
      anterior: { situacao: antes.situacao, filiais: codigos(antes.filiais) },
      novo: { recurso: def.nome, chave: recurso, ligado: situacao === "ligado", situacao, filiais: codigos(escolhidas), aprovado_por: aprovadoPor || undefined, motivo: motivo || undefined },
    });
    revalidatePath("/", "layout");
    if (!registrou) return { erro: FORA_DA_AUDITORIA };
  } catch (e) {
    console.error("[recursos] não gravou:", mensagemDoErro(e));
    return { erro: NAO_SALVOU };
  }
}
