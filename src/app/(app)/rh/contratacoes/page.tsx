import Link from "next/link";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { type ArquivoContratacao, DOCUMENTOS_CONTRATACAO } from "@/lib/rh/contratacao";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { criarContratacao, cancelarContratacao } from "./actions";
import { CopiarLink, FormularioNovoLink } from "./componentes";

export const metadata = { title: "Links de contratação" };

const ROTULO_STATUS: Record<string, string> = {
  aberta: "Aguardando envio",
  enviada: "Enviado",
  cancelada: "Cancelado",
};

function formatarDataHora(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default async function ContratacoesPage() {
  await exigirAcesso("/rh/contratacoes");
  const supabase = await createClient();
  const admin = createAdminClient();
  const { data: linhas } = await supabase
    .from("rh_contratacoes")
    .select("id, token, nome_previsto, criado_em, expira_em, enviada_em, status, dados, arquivos")
    .order("criado_em", { ascending: false })
    .limit(100);

  // links para abrir os documentos enviados (válidos por 1 hora)
  const documentos = new Map<string, { tipo: string; nome: string; url: string | null }[]>();
  if (admin) {
    for (const l of linhas ?? []) {
      const arquivos = (Array.isArray(l.arquivos) ? l.arquivos : []) as unknown as ArquivoContratacao[];
      const lista = await Promise.all(
        arquivos.map(async (a) => {
          const { data } = await admin.storage.from("contratacoes").createSignedUrl(a.caminho, 3600);
          return { tipo: a.tipo, nome: a.nome, url: data?.signedUrl ?? null };
        }),
      );
      documentos.set(l.id, lista);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Pessoas"
        titulo="Links de contratação"
        descricao="Envie o link para a pessoa preencher o formulário de admissão e mandar os documentos. O link vale por 72 horas."
      />

      <FormularioNovoLink action={criarContratacao} />

      <div className="mt-6 space-y-4">
        {(linhas ?? []).length === 0 && <p className="text-sm text-muted-foreground">Nenhum link criado ainda.</p>}
        {(linhas ?? []).map((l) => {
          const dados = (l.dados ?? {}) as Record<string, string>;
          const expirado = l.status === "aberta" && new Date(l.expira_em) < new Date();
          const docs = documentos.get(l.id) ?? [];
          return (
            <div key={l.id} className="rounded-lg border bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{dados.nome || l.nome_previsto || "Sem nome"}</p>
                  <p className="text-xs text-muted-foreground">
                    Criado em {formatarDataHora(l.criado_em)} · válido até {formatarDataHora(l.expira_em)}
                  </p>
                </div>
                <span className="rounded-full border px-3 py-1 text-xs">
                  {expirado ? "Expirado" : ROTULO_STATUS[l.status] ?? l.status}
                </span>
              </div>

              {l.status === "aberta" && !expirado && (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <CopiarLink token={l.token} />
                  <ConfirmarAcao
                    titulo="Cancelar este link?"
                    descricao="A pessoa não consegue mais enviar os dados por ele. Para receber de novo, será preciso criar outro link."
                    rotuloBotao="Cancelar link"
                    variant="destructive"
                    tamanho="xs"
                    action={cancelarContratacao}
                    campos={{ id: l.id }}
                  />
                </div>
              )}

              {l.status === "enviada" && (
                <div className="mt-3 space-y-3 text-sm">
                  <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                    {Object.entries(dados).map(([campo, valor]) => (
                      <div key={campo} className="flex gap-2">
                        <dt className="text-muted-foreground">{campo.replaceAll("_", " ")}:</dt>
                        <dd>{valor || "—"}</dd>
                      </div>
                    ))}
                  </dl>
                  <div>
                    <p className="font-medium">Documentos</p>
                    <ul className="mt-1 space-y-1">
                      {DOCUMENTOS_CONTRATACAO.map((d) => {
                        const arquivo = docs.find((x) => x.tipo === d.tipo);
                        return (
                          <li key={d.tipo}>
                            {d.rotulo}:{" "}
                            {arquivo?.url ? (
                              <a href={arquivo.url} target="_blank" rel="noopener noreferrer" className="underline">
                                abrir ({arquivo.nome})
                              </a>
                            ) : (
                              <span className="text-muted-foreground">não enviado</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                  <Link
                    href={`/rh/funcionarios/novo?contratacao=${l.id}`}
                    className="inline-block rounded-md bg-[#ffd100] px-4 py-2 text-sm font-semibold text-black"
                  >
                    Criar funcionário com estes dados
                  </Link>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
