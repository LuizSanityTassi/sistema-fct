import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { Aviso, AvisoFalhas } from "@/components/layout/aviso";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio } from "@/components/layout/painel";
import { Paginacao } from "@/components/layout/paginacao";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { exigirAcesso } from "@/lib/auth/session";
import { criarLeitor, dados } from "@/lib/data/consulta";
import { contarSangriasParaOmie, lerFiltrosSangrias, listarSangrias, opcoesDeCadastro, TAMANHO_PAGINA_SANGRIAS, totaisSangrias } from "@/lib/data/sangrias";
import { formatarData, formatarMoeda } from "@/lib/formatos";
import { ehSituacaoSangria, SITUACOES_SANGRIA, situacaoNoOmie, TOM_SANGRIA, type SituacaoSangria } from "@/lib/sangrias/rotulos";
import { createClient } from "@/lib/supabase/server";
import { diasAtras } from "@/lib/validacao/datas";
import { conferirSangrias, enviarPendentesAoOmie } from "../../sangrias/actions";
import { EnviarPendentes } from "./[id]/acoes-omie";
import { ConferenciaLista } from "./conferencia-lista";

export const metadata = { title: "Conferência de sangrias" };
// conferir em lote já lança no Omie, uma a uma
export const maxDuration = 300;

/** Conferência das sangrias (financeiro): separada do lançamento, que a loja faz em Operação → Sangrias. */
export default async function ConferenciaSangriasPage({ searchParams }: PageProps<"/financeiro/sangrias">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/financeiro/sangrias"), searchParams]);
  const podeConferir = sessao.papel === "admin" || sessao.papel === "financeiro";
  // padrão da conferência: as que estão A CONFERIR, dos últimos 90 dias
  const filtros = lerFiltrosSangrias(sp, diasAtras(90));
  const situacaoParam = typeof sp.situacao === "string" ? sp.situacao : "pendente";
  filtros.situacao = ehSituacaoSangria(situacaoParam) ? situacaoParam : undefined;

  const supabase = await createClient();
  const { falhas, ler } = criarLeitor("conferência de sangrias");
  const [{ itens, total, pagina, paginas, qtdAnexos }, somas, opcoes, lojas, paraOmie] = await Promise.all([
    listarSangrias(filtros),
    ler("os totais do período", () => totaisSangrias(filtros)),
    ler("os bancos", opcoesDeCadastro),
    ler("as filiais", () => dados(supabase.from("branches").select("id, codigo, nome").eq("ativo", true).order("codigo"))),
    podeConferir ? ler("quantas conferidas esperam o Omie", contarSangriasParaOmie) : 0,
  ]);
  const params = { filial: filtros.filial, conta: filtros.conta, de: filtros.de, ate: filtros.ate, situacao: filtros.situacao ?? "todas" };
  const linkSituacao = (s: string) => `/financeiro/sangrias?${new URLSearchParams(Object.entries({ ...params, situacao: s }).filter((e): e is [string, string] => !!e[1])).toString()}`;
  const linhas = itens.map((s) => {
    const f = s.filial as { codigo: string; nome: string } | null;
    return {
      id: s.id,
      loja: f?.codigo ?? "—",
      lojaNome: f?.nome ?? "",
      deposito: formatarData(s.data_deposito),
      retirada: formatarData(s.data_retirada),
      banco: s.conta_apelido,
      numero: s.numero_deposito,
      valor: formatarMoeda(Number(s.valor)),
      anexos: qtdAnexos.get(s.id) ?? 0,
      situacao: s.situacao,
      cadastro: s.criada_por_nome ?? "—",
      omie: situacaoNoOmie(s),
    };
  });

  return (
    <>
      <PageHeader
        eyebrow="Financeiro"
        titulo="Conferência de sangrias"
        descricao="Confira cada depósito com o extrato do banco: valor, data, nº do depósito e o comprovante enviado pela loja. O lançamento fica com a loja em Operação → Sangrias."
      />

      <form method="get" className="mb-4 grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1.2fr_auto_auto_1fr_auto]">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Filial</span>
          <SelectNativo name="filial" defaultValue={filtros.filial ?? ""}>
            <option value="">Todas</option>
            {(lojas ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.codigo} — {l.nome}
              </option>
            ))}
          </SelectNativo>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Banco</span>
          <SelectNativo name="conta" defaultValue={filtros.conta ?? ""}>
            <option value="">Todos</option>
            {opcoes?.contas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.apelido}
              </option>
            ))}
          </SelectNativo>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Depósito de</span>
          <Input type="date" name="de" defaultValue={filtros.de} />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">até</span>
          <Input type="date" name="ate" defaultValue={filtros.ate} />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Situação</span>
          <SelectNativo name="situacao" defaultValue={filtros.situacao ?? "todas"}>
            <option value="todas">Todas</option>
            {Object.entries(SITUACOES_SANGRIA).map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </SelectNativo>
        </label>
        <div className="flex items-end">
          <Button type="submit" variant="outline" className="w-full">
            Pesquisar
          </Button>
        </div>
      </form>

      {filtros.aviso && (
        <Aviso tom="atencao" className="mb-4">
          {filtros.aviso}
        </Aviso>
      )}
      <AvisoFalhas falhas={falhas} className="mb-4" />

      <div className="mb-4 grid gap-3 sm:grid-cols-3 sm:gap-4">
        {(["pendente", "conferida", "cancelada"] as SituacaoSangria[]).map((s) => (
          <Link key={s} href={linkSituacao(s)} className={`rounded-xl border bg-card p-4 ${filtros.situacao === s ? "ring-2 ring-primary/20" : ""}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="rotulo">{SITUACOES_SANGRIA[s]}</p>
              <Status tom={TOM_SANGRIA[s]}>{somas ? somas[s].qtd : "—"}</Status>
            </div>
            <p className="mt-1.5 numero-sm">{somas ? formatarMoeda(somas[s].valor) : "—"}</p>
          </Link>
        ))}
      </div>

      {podeConferir && (
        <section className="mb-4 flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="text-sm">
            <p className="font-medium">Omie</p>
            <p className="text-muted-foreground">
              Conferida, a sangria vai sozinha para o Omie (no lugar da Zanini), depois de o portal conferir que ela não está lá.{" "}
              {paraOmie === null
                ? "Não consegui ver agora se alguma conferida ainda não foi."
                : paraOmie
                  ? `${paraOmie === 1 ? "1 conferida ainda não foi" : `${paraOmie} conferidas ainda não foram`}: mande agora.`
                  : "Nenhuma conferida esperando envio."}
            </p>
          </div>
          <EnviarPendentes action={enviarPendentesAoOmie} quantidade={paraOmie} />
        </section>
      )}

      <section className="rounded-xl border bg-card">
        {linhas.length === 0 ? (
          <EstadoVazio
            icone={ClipboardCheck}
            titulo={filtros.situacao === "pendente" ? "Nada a conferir" : "Nenhuma sangria com esses filtros"}
            descricao={filtros.situacao === "pendente" ? "Todas as sangrias do período já foram conferidas." : "Mude o período, a filial ou a situação."}
          />
        ) : (
          <>
            <ConferenciaLista linhas={linhas} action={conferirSangrias} podeConferir={podeConferir} />
            {paginas > 1 && (
              <div className="border-t px-5 py-3">
                <Paginacao pagina={pagina} paginas={paginas} total={total} tamanho={TAMANHO_PAGINA_SANGRIAS} params={params} />
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
