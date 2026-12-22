import "server-only";
import { getSessao } from "@/lib/auth/session";
import { mensagemDoErro } from "@/lib/data/consulta";
import { createAdminClient } from "@/lib/supabase/admin";
import { BUCKET_ENTRADA, campoDaEntrada, lerReferencia } from "./entrada";

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

/** Pasta de quem está enviando: a pessoa logada ou, no link de contratação, o convite ainda aberto. Null = não pode enviar. */
export async function donoDaEntrada(convite?: string): Promise<string | null> {
  if (convite === undefined) return `pessoa/${(await getSessao()).id}`;
  const admin = createAdminClient();
  if (!admin || !convite) return null;
  const { data, error } = await admin.from("rh_contratacoes").select("id").eq("token", convite).eq("status", "aberta").gt("expira_em", new Date().toISOString()).maybeSingle();
  if (error) console.error("[entrada] não consegui conferir o convite:", error.message);
  return data ? `convite/${data.id}` : null;
}

export type Recebidos = {
  arquivos: File[];
  /** O arquivo já tinha chegado mas não está mais lá, ou não é de quem enviou. */
  erro?: string;
  /** Apaga da entrada. Chamar só depois que tudo foi gravado: com erro, a pessoa corrige e envia de novo sem escolher o arquivo outra vez. */
  descartar: () => Promise<void>;
};

/**
 * Arquivos de um campo `CampoArquivo`, tenham vindo junto no formulário ou direto para a entrada. A regra (tipo e tamanho) é
 * conferida por quem chama, com `erroDoArquivo`: o que o navegador conferiu não vale como garantia.
 */
export async function receberArquivos(fd: FormData, campo: string, convite?: string): Promise<Recebidos> {
  const juntos = fd.getAll(campo).filter((v): v is File => v instanceof File && v.size > 0);
  const enviados = fd.getAll(campoDaEntrada(campo));
  if (!enviados.length) return { arquivos: juntos, descartar: async () => {} };

  const naoAchei = { arquivos: [], erro: "Não encontrei o arquivo enviado. Escolha o arquivo de novo.", descartar: async () => {} };
  const referencias = enviados.map(lerReferencia).filter((r) => r !== null);
  const dono = await donoDaEntrada(convite);
  const admin = createAdminClient();
  // cada pessoa só usa o que está na pasta dela
  if (!admin || !dono || referencias.length !== enviados.length || referencias.some((r) => !r.caminho.startsWith(`${dono}/`))) return naoAchei;

  const arquivos: File[] = [...juntos];
  for (const r of referencias) {
    const { data, error } = await admin.storage.from(BUCKET_ENTRADA).download(r.caminho);
    if (error) {
      console.error("[entrada] não consegui ler o arquivo enviado:", mensagemDoErro(error));
      return naoAchei;
    }
    arquivos.push(new File([data], r.nome, { type: data.type }));
  }
  return {
    arquivos,
    descartar: async () => {
      const { error } = await admin.storage.from(BUCKET_ENTRADA).remove(referencias.map((r) => r.caminho));
      if (error) console.error("[entrada] não consegui apagar o arquivo já usado:", mensagemDoErro(error));
    },
  };
}

/** Para o campo de um arquivo só. */
export async function receberArquivo(fd: FormData, campo: string, convite?: string) {
  const { arquivos, ...resto } = await receberArquivos(fd, campo, convite);
  return { arquivo: arquivos[0] ?? null, ...resto };
}

const UM_DIA_MS = 24 * 60 * 60 * 1000;

/** Apaga o que foi enviado há mais de um dia e nunca foi usado (formulário abandonado). */
export async function limparEntrada(admin: Admin, agora = Date.now()) {
  const entrada = admin.storage.from(BUCKET_ENTRADA);
  const listar = async (pasta: string) => {
    const { data, error } = await entrada.list(pasta, { limit: 1000 });
    if (error) throw new Error(mensagemDoErro(error));
    return data;
  };
  try {
    for (const raiz of ["pessoa", "convite"])
      for (const dono of await listar(raiz)) {
        const pasta = `${raiz}/${dono.name}`;
        const velhos = (await listar(pasta)).filter((a) => a.created_at && agora - Date.parse(a.created_at) > UM_DIA_MS);
        if (velhos.length) await entrada.remove(velhos.map((a) => `${pasta}/${a.name}`));
      }
  } catch (e) {
    console.error("[entrada] limpeza:", mensagemDoErro(e));
  }
}
