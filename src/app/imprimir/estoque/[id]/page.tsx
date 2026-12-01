import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BotaoImprimir } from "@/app/etiquetas/ti/imprimir";
import { getSessao } from "@/lib/auth/session";
import { Base, comSinal, dataHora, duracao, fmt, linhasResultado, montarContagem, ROTULO_SITUACAO, resumo, type Evento, type LinhaResultado, type ProdutoBase } from "@/lib/estoque/motor";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Relatório de auditoria de estoque" };

/** Hora da geração do relatório (página do servidor, renderizada uma vez). */
const agoraMs = () => Date.now();

type Abrir = {
  meta: { id: string; codigo: string; filial: string; setor: string | null; modo: string; situacao: string; criadoPor: string | null; arquivo: string | null; hash: string | null; temEstoque: boolean };
  veEstoque: boolean;
  estoque: Record<string, number | null> | null;
  produtos: ProdutoBase[];
};

/** Relatório da auditoria de estoque (para imprimir ou salvar em PDF), montado com os mesmos eventos da contagem. */
export default async function ImprimirEstoquePage({ params }: PageProps<"/imprimir/estoque/[id]">) {
  const [, { id }] = await Promise.all([getSessao(), params]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("aud_estoque_abrir", { p_id: id, p_com_produtos: true });
  if (error || !data) notFound();
  const a = data as unknown as Abrir;
  const eventos: Evento[] = [];
  let desde = 0;
  for (let i = 0; i < 200; i++) {
    const { data: r, error: e2 } = await supabase.rpc("aud_estoque_receber", { p_id: id, p_desde: desde });
    if (e2 || !r) break;
    const lote = r as unknown as { eventos: Evento[]; ultimo: number; fim: boolean };
    eventos.push(...lote.eventos);
    desde = lote.ultimo;
    if (lote.fim) break;
  }
  const base = new Base(a.produtos ?? [], a.estoque);
  const S = montarContagem(eventos);
  const s = resumo(base, S);
  const temE = a.meta.temEstoque && a.veEstoque;
  const temRec = Object.keys(S.recount).length > 0;
  const div = temE ? linhasResultado(base, S, { filtro: "divergentes", ordem: "falta" }) : [];
  const nao = linhasResultado(base, S, { filtro: "nao", ordem: "nome" });
  const nc = linhasResultado(base, S, { filtro: "naocad", ordem: "nome" });
  const m = a.meta;
  const geradoEm = agoraMs();

  return (
    <main className="mx-auto w-full max-w-[210mm] bg-white p-6 text-[11px] text-black print:p-0">
      <style>{`@page { size: A4 portrait; margin: 12mm; } @media print { .nao-imprimir { display: none !important; } body { background: #fff; } tr { break-inside: avoid; } }`}</style>
      <div className="nao-imprimir mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-600">Para PDF, escolha “Salvar como PDF” na janela de impressão.</p>
        <div className="flex gap-2">
          <Link href={`/auditoria/estoque/contagem/${m.id}`} className="inline-flex h-9 items-center rounded-lg border px-3 text-sm">
            Voltar
          </Link>
          <BotaoImprimir />
        </div>
      </div>

      <header className="flex items-center gap-4 border-b-2 border-black pb-2">
        <Image src="/marca/fct-emblema.png" alt="Farmácia do Trabalhador" width={60} height={54} className="h-auto" />
        <div>
          <p className="text-base font-bold">FARMÁCIA DO TRABALHADOR</p>
          <p className="text-sm font-bold">RELATÓRIO DE AUDITORIA DE ESTOQUE</p>
        </div>
      </header>

      <table className="mt-2 w-full border-collapse [&_td]:border [&_td]:border-gray-400 [&_td]:px-1.5 [&_td]:py-1">
        <tbody>
          <tr>
            <td>
              <b>Filial:</b> {m.filial}
            </td>
            <td>
              <b>Responsável:</b> {m.criadoPor ?? "—"}
            </td>
            <td>
              <b>Tipo:</b> {m.modo === "cega" ? "Auditoria cega" : "Auditoria assistida"}
            </td>
          </tr>
          <tr>
            <td>
              <b>Início:</b> {dataHora(S.inicio)}
            </td>
            <td>
              <b>Final:</b> {S.fim ? dataHora(S.fim) : "(não finalizada)"}
            </td>
            <td>
              <b>Duração:</b> {S.inicio ? duracao((S.fim || geradoEm) - S.inicio).texto : ""}
            </td>
          </tr>
          <tr>
            <td colSpan={3}>
              <b>Auditores:</b>{" "}
              {Object.entries(S.equipe)
                .map(([u, x]) => `${u} (${fmt(x.unidades)} un.)`)
                .join(", ") || "—"}
            </td>
          </tr>
          <tr>
            <td colSpan={3}>
              <b>Arquivo Trier:</b> {m.arquivo ?? "—"} (id {m.hash ?? "—"}) · código da auditoria {m.codigo}
              {m.setor ? ` · Setor: ${m.setor}` : ""}
              {m.situacao === "cancelada" ? " · CANCELADA" : ""}
            </td>
          </tr>
        </tbody>
      </table>

      <h2 className="mt-4 mb-1 text-xs font-bold">RESUMO</h2>
      <table className="border-collapse [&_td]:border [&_td]:border-gray-400 [&_td]:px-1.5 [&_td]:py-0.5 [&_td:last-child]:text-right">
        <tbody>
          <tr>
            <td>Produtos analisados (base)</td>
            <td>{fmt(s.base)}</td>
          </tr>
          <tr>
            <td>Produtos contados</td>
            <td>{fmt(s.auditados)}</td>
          </tr>
          {temE && (
            <>
              <tr>
                <td>Sem divergência</td>
                <td>{fmt(s.ok)}</td>
              </tr>
              <tr>
                <td>Divergências</td>
                <td>
                  {fmt(s.diverg)} (faltas {fmt(s.falta)} · sobras {fmt(s.sobra)})
                </td>
              </tr>
            </>
          )}
          <tr>
            <td>Não contados</td>
            <td>{fmt(s.naoAud)}</td>
          </tr>
          <tr>
            <td>Contados como zero</td>
            <td>{fmt(s.zero)}</td>
          </tr>
          <tr>
            <td>Códigos não cadastrados</td>
            <td>{fmt(s.naoCad)}</td>
          </tr>
        </tbody>
      </table>

      {temE && (
        <>
          <h2 className="mt-4 mb-1 text-xs font-bold">DIVERGÊNCIAS ({fmt(div.length)})</h2>
          {div.length ? <Tabela linhas={div} comEstoque comRec={temRec} /> : <p>Nenhuma divergência.</p>}
        </>
      )}
      {nc.length > 0 && (
        <>
          <h2 className="mt-4 mb-1 text-xs font-bold">CÓDIGOS NÃO CADASTRADOS ({fmt(nc.length)})</h2>
          <Tabela linhas={nc} comEstoque={false} comRec={false} />
        </>
      )}
      {nao.length > 0 && (
        <>
          <h2 className="mt-4 mb-1 text-xs font-bold">NÃO CONTADOS ({fmt(nao.length)})</h2>
          {nao.length > 400 ? <p>{fmt(nao.length)} produtos não foram contados: a lista completa está no Excel.</p> : <Tabela linhas={nao} comEstoque={temE} comRec={false} />}
        </>
      )}

      <div className="mt-12 flex gap-10">
        <div className="flex-1 border-t border-black pt-1 text-center">
          Assinatura do auditor
          <br />
          {m.criadoPor ?? ""}
        </div>
        <div className="flex-1 border-t border-black pt-1 text-center">Responsável da filial</div>
      </div>
      <p className="mt-4 text-[9px]">
        Gerado em {dataHora(geradoEm)} · {fmt(S.log.length)} registros no histórico da auditoria.
      </p>
    </main>
  );
}

function Tabela({ linhas, comEstoque, comRec }: { linhas: LinhaResultado[]; comEstoque: boolean; comRec: boolean }) {
  return (
    <table className="w-full border-collapse [&_td]:border [&_td]:border-gray-400 [&_td]:px-1 [&_td]:py-0.5 [&_th]:border [&_th]:border-gray-400 [&_th]:bg-gray-100 [&_th]:px-1 [&_th]:py-0.5 [&_th]:text-left">
      <thead>
        <tr>
          <th>Produto</th>
          <th>Cód. barras</th>
          <th>Cód.</th>
          {comEstoque && <th className="text-right">Sistema</th>}
          {comRec && comEstoque && (
            <>
              <th className="text-right">1ª cont.</th>
              <th className="text-right">Recont.</th>
            </>
          )}
          <th className="text-right">Físico</th>
          {comEstoque && <th className="text-right">Diferença</th>}
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((r) => (
          <tr key={r.id}>
            <td>{r.desc}</td>
            <td>{r.barcode}</td>
            <td>{r.code}</td>
            {comEstoque && <td className="text-right">{fmt(r.expected)}</td>}
            {comRec && comEstoque && (
              <>
                <td className="text-right">{r.rec ? fmt(r.rec.first) : ""}</td>
                <td className="text-right">{r.rec && r.rec.second != null ? fmt(r.rec.second) : ""}</td>
              </>
            )}
            <td className="text-right">{r.aud ? fmt(r.fc) : "—"}</td>
            {comEstoque && <td className="text-right">{r.aud ? comSinal(r.diff) : "—"}</td>}
            <td>{ROTULO_SITUACAO[r.st]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
