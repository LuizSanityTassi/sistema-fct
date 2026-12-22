// USO EXCLUSIVO NO SERVIDOR: as ações do relógio de ponto passam por aqui.
import { unstable_rethrow } from "next/navigation";
import { getSessao, SEM_PERMISSAO, type Sessao } from "@/lib/auth/session";
import { mensagemDoErro } from "@/lib/data/consulta";
import { operaRelogio } from "@/lib/data/ponto";
import { createAdminClient } from "@/lib/supabase/admin";

type Recusa = { ok: false; erro: string };

/** Só segue para quem opera o relógio. A tela fica aberta o dia todo no balcão: falha de leitura vira aviso, não derruba o relógio. */
export async function noRelogio<T>(fn: (sessao: Sessao) => Promise<T>): Promise<T | Recusa> {
  try {
    const sessao = await getSessao();
    if (!operaRelogio(sessao)) return { ok: false, erro: SEM_PERMISSAO };
    return await fn(sessao);
  } catch (e) {
    unstable_rethrow(e);
    console.error("[relogio]", mensagemDoErro(e));
    return { ok: false, erro: "Não consegui falar com o servidor agora. Tente de novo." };
  }
}

type Resposta = { data: unknown; error: { message: string; code?: string } | null };
type Servico = NonNullable<ReturnType<typeof createAdminClient>>;

/** Recusa que a própria função do banco escreveu (raise com P0001): é a resposta para a pessoa. */
const RECUSA_DO_BANCO = "P0001";

/**
 * A marcação é gravada pelo servidor do portal, em nome de quem está com o relógio aberto: é assim que o banco sabe que o aparelho e o IP
 * foram lidos aqui. Se esse caminho não responder (sem a chave de serviço ou sem a migração 0260), vai pelo login da pessoa, como
 * sempre foi: o relógio não pode parar, e a marcação fica com a indicação de que não passou pelo servidor.
 */
export async function gravarMarcacao(peloServidor: (servico: Servico) => PromiseLike<Resposta>, peloLogin: () => PromiseLike<Resposta>): Promise<Resposta> {
  const servico = createAdminClient();
  if (servico) {
    const r = await peloServidor(servico);
    if (!r.error || r.error.code === RECUSA_DO_BANCO) return r;
    console.error("[relogio] gravar pelo servidor:", r.error.code, mensagemDoErro(r.error));
  }
  return peloLogin();
}
