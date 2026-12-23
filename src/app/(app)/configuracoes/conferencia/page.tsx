import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { BotaoAcao } from "@/components/form/botao-acao";
import { Aviso, AvisoFalhas } from "@/components/layout/aviso";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { exigirAcesso } from "@/lib/auth/session";
import { achados, GRUPOS, naoConferidos, regraDe, type GrupoConferencia, type ItemConferencia } from "@/lib/conferencia/regras";
import { ultimaConferencia } from "@/lib/data/conferencia";
import { criarLeitor } from "@/lib/data/consulta";
import { formatarDataHora } from "@/lib/formatos";
import { createClient } from "@/lib/supabase/server";
import { conferirAgora } from "./actions";

export const metadata = { title: "Conferência dos dados" };

function Linha({ i }: { i: ItemConferencia }) {
  const r = regraDe(i.chave);
  const n = i.quantidade;
  return (
    <li className="flex flex-col gap-1.5 px-5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <h3 className="text-sm font-medium">{r.nome}</h3>
        <p className="text-xs text-muted-foreground">{r.confere}</p>
        {!!n && (
          <>
            <p className="mt-1.5 text-sm break-words">
              {i.exemplos.join(" · ")}
              {n > i.exemplos.length && <span className="text-muted-foreground"> e mais {(n - i.exemplos.length).toLocaleString("pt-BR")}</span>}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {r.fazer} <Link href={r.tela} className="text-foreground underline underline-offset-2">Abrir a tela</Link>
            </p>
          </>
        )}
      </div>
      <div className="shrink-0">
        {n === null ? <Status tom="atencao">Não conferido</Status> : n === 0 ? <Status tom="sucesso">Certo</Status> : <Status tom={r.grave ? "perigo" : "atencao"}>{n.toLocaleString("pt-BR")} para ver</Status>}
      </div>
    </li>
  );
}

export default async function ConferenciaPage() {
  await exigirAcesso("/configuracoes/conferencia");
  const supabase = await createClient();
  const { falhas, ler } = criarLeitor("conferencia");
  const ultima = await ler("a última conferência", () => ultimaConferencia(supabase));
  const itens = ultima?.itens ?? [];
  const falhou = naoConferidos(itens).length;

  return (
    <>
      <PageHeader
        titulo="Conferência dos dados"
        descricao="Compara os números entre os módulos e procura cadastro incompleto, repetido ou sem ligação. Roda todo dia às 7h15 e só avisa: nenhum dado é corrigido sozinho."
        acoes={
          <BotaoAcao action={conferirAgora} sucesso="Conferência refeita" rotuloPendente="Conferindo…">
            <RefreshCw data-icon="inline-start" aria-hidden />
            Conferir agora
          </BotaoAcao>
        }
      />
      <AvisoFalhas falhas={falhas} className="mb-4" />
      {ultima && (
        <p className="mb-4 text-sm text-muted-foreground">
          Conferido em {formatarDataHora(ultima.em)}: {achados(itens).length} de {itens.length} conferências têm algo para ver. Dado parado ou atrasado fica em{" "}
          <Link href="/configuracoes/saude" className="text-foreground underline underline-offset-2">Saúde das integrações</Link>.
        </p>
      )}
      {falhou > 0 && (
        <Aviso tom="atencao" className="mb-4">
          {falhou} {falhou === 1 ? "conferência não pôde" : "conferências não puderam"} ser feita{falhou === 1 ? "" : "s"}. Não quer dizer que está certo: tente de novo em “Conferir agora”.
        </Aviso>
      )}
      {!ultima && !falhas.length && (
        <section className="rounded-xl border bg-card">
          <EstadoVazio titulo="Ainda não foi conferido" descricao="Clique em “Conferir agora” ou espere a rodada das 7h15." />
        </section>
      )}
      {ultima && (
        <div className="space-y-4">
          {(Object.keys(GRUPOS) as GrupoConferencia[]).map((g) => (
            <Painel key={g} titulo={GRUPOS[g]}>
              <ul className="divide-y border-t">
                {itens.filter((i) => regraDe(i.chave).grupo === g).map((i) => (
                  <Linha key={i.chave} i={i} />
                ))}
              </ul>
            </Painel>
          ))}
        </div>
      )}
    </>
  );
}
