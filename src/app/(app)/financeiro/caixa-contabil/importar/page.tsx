import Link from "next/link";
import { redirect } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { AvisoSucesso } from "@/components/form/campo";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { podeExcluirLancamento, podeLancar } from "@/lib/financeiro/permissoes";
import { formatarDataHora, formatarMoeda, pluralizar } from "@/lib/formatos";
import { INICIO_ENCARGOS_OMIE, resumoEncargosMes, type ResumoEncargosMes } from "@/lib/financeiro/encargos-omie";
import { rotuloCompetencia, somarMeses } from "@/lib/rh/competencia";
import { createClient } from "@/lib/supabase/server";
import { desfazerLoteImportacao, importarOmie } from "../../importar/actions";
import { ImportarForm } from "../../importar/importar-form";
import { AbasCaixaContabil } from "../abas";
import { lancarEncargos } from "./encargos-actions";

export const metadata = { title: "Importar novo mês · Caixa contábil" };

const ESTA_TELA = "/financeiro/caixa-contabil/importar";
const hojeBrasil = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);

/**
 * Aba "Importar novo mês" do Caixa contábil: todo mês o contador sobe os relatórios do Omie do mês (Fluxo Por Filial
 * ou Contas a Pagar/Receber); só as linhas do mês escolhido entram, com a mesma prévia e proteção contra duplicidade
 * da importação do Omie.
 */
export default async function ImportarCaixaContabilPage({ searchParams }: PageProps<"/financeiro/caixa-contabil/importar">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/financeiro/caixa-contabil"), searchParams]);
  if (!podeLancar(sessao.papel)) redirect("/financeiro/caixa-contabil");
  const supabase = await createClient();
  const { data: ultimoLanc } = await supabase.from("fin_lancamentos").select("competencia").order("competencia", { ascending: false }).limit(1).maybeSingle();
  const ultimo = ultimoLanc?.competencia?.trim() ?? null;
  const hoje = hojeBrasil();
  // sugestão: o mês seguinte ao último com lançamentos, sem passar do mês passado (o mês corrente ainda não fechou)
  const mesPassado = somarMeses(hoje.slice(0, 7), -1);
  const sugerido = ultimo ? (somarMeses(ultimo, 1) <= mesPassado ? somarMeses(ultimo, 1) : mesPassado) : mesPassado;
  const { count: qtdUltimo } = ultimo ? await supabase.from("fin_lancamentos").select("id", { count: "exact", head: true }).eq("competencia", ultimo) : { count: 0 };

  const inseridos = typeof sp.inseridos === "string" ? Number(sp.inseridos) : null;
  const desfeito = typeof sp.desfeito === "string" ? Number(sp.desfeito) : null;
  const mesImportado = typeof sp.mes === "string" && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : null;
  const erro = typeof sp.erro === "string" ? sp.erro : null;

  // juros, multas e descontos do Omie (lidos pelo robô do caixa): o mês passado, ou o escolhido
  const mesEncargos = typeof sp.encargos === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.encargos) && sp.encargos >= INICIO_ENCARGOS_OMIE.slice(0, 7) && sp.encargos <= mesPassado ? sp.encargos : mesPassado;
  let encargos: ResumoEncargosMes | null = null;
  let erroEncargos: string | null = null;
  try {
    encargos = await resumoEncargosMes(supabase, mesEncargos);
  } catch (e) {
    erroEncargos = e instanceof Error ? e.message : "falha ao ler";
  }

  return (
    <>
      <PageHeader
        eyebrow="Financeiro · Caixa contábil"
        titulo="Importar novo mês"
        descricao="Todo mês o contador envia aqui os relatórios do Omie do mês. Só as linhas do mês escolhido entram; o resto do arquivo fica de fora. Nada é gravado antes da prévia."
      />
      <AbasCaixaContabil ativa="importar" podeImportar />

      <section aria-label="Situação" className="mb-4 rounded-xl border bg-card p-4 text-sm">
        {ultimo ? (
          <p>
            Último mês com lançamentos: <span className="font-semibold">{rotuloCompetencia(ultimo)}</span> ({pluralizar(qtdUltimo ?? 0, "lançamento", "lançamentos")}) · próximo a importar:{" "}
            <span className="font-semibold">{rotuloCompetencia(somarMeses(ultimo, 1))}</span>.
          </p>
        ) : (
          <p>Ainda não há lançamentos no financeiro.</p>
        )}
      </section>

      {inseridos !== null && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
          <span>
            {pluralizar(inseridos, "lançamento importado", "lançamentos importados")}
            {mesImportado ? ` de ${rotuloCompetencia(mesImportado)}` : ""}
            {Number(sp.pulados ?? 0) > 0 ? ` · ${sp.pulados} duplicado(s) pulado(s)` : ""}.
          </span>
          <Link href={`/financeiro/caixa-contabil${mesImportado ? `?ano=${mesImportado.slice(0, 4)}` : ""}`} className="underline">
            ver no Caixa contábil
          </Link>
          {typeof sp.lote === "string" && inseridos > 0 && podeExcluirLancamento(sessao.papel) && (
            <ConfirmarAcao
              titulo="Desfazer esta importação?"
              descricao={`Remove os ${inseridos} lançamentos deste lote. A auditoria guarda o registro.`}
              rotuloBotao="Desfazer importação"
              variant="destructive"
              action={desfazerLoteImportacao}
              campos={{ lote: sp.lote, voltar: ESTA_TELA }}
            />
          )}
        </div>
      )}
      {desfeito !== null && (
        <div className="mb-4">
          <AvisoSucesso mensagem={`Importação desfeita: ${pluralizar(desfeito, "lançamento removido", "lançamentos removidos")}.`} />
        </div>
      )}
      {erro && (
        <div role="alert" className="mb-4 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{erro}</p>
        </div>
      )}

      <ImportarForm action={importarOmie} anoPadrao={Number(sugerido.slice(0, 4))} hoje={hoje} mesPadrao={sugerido} voltar={ESTA_TELA} />

      <EncargosOmie resumo={encargos} erro={erroEncargos} mes={mesEncargos} mesMaximo={mesPassado} />

      <p className="mt-4 text-xs text-muted-foreground">
        Todas as importações (de qualquer mês) e o desfazer ficam em{" "}
        <Link href="/financeiro/importar" className="underline">
          Financeiro → Importar do Omie
        </Link>
        .
      </p>
    </>
  );
}

/** Juros, multas e descontos das baixas do Omie: o robô lê de madrugada; aqui a pessoa lança o mês inteiro de uma vez. */
function EncargosOmie({ resumo, erro, mes, mesMaximo }: { resumo: ResumoEncargosMes | null; erro: string | null; mes: string; mesMaximo: string }) {
  const totalLinhas = resumo?.empresas.reduce((s, e) => s + e.linhas, 0) ?? 0;
  return (
    <section aria-labelledby="encargos-titulo" className="mt-6 rounded-xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="encargos-titulo" className="font-semibold">
            Juros, multas e descontos do Omie
          </h2>
          <p className="mt-1 max-w-3xl text-muted-foreground">
            A planilha do Fluxo de Caixa traz o valor do título, sem os juros e a multa pagos e sem abater o desconto. O robô do caixa lê de madrugada as baixas de contas a pagar e
            separa esses valores por baixa e filial. Juros e multas entram em Despesas Financeiras; descontos, em Receitas Financeiras → Descontos Obtidos.
          </p>
        </div>
        <form method="get" className="flex items-end gap-2">
          <label className="grid gap-1 text-xs text-muted-foreground">
            Mês
            <input type="month" name="encargos" defaultValue={mes} min={INICIO_ENCARGOS_OMIE.slice(0, 7)} max={mesMaximo} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" />
          </label>
          <button type="submit" className="h-9 rounded-md border px-3 text-sm hover:bg-muted">
            Ver
          </button>
        </form>
      </div>

      {erro && <p className="mt-3 text-red-700">{erro}</p>}
      {resumo && (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-medium">Empresa</th>
                  <th className="py-1 pr-3 font-medium">Dias lidos</th>
                  <th className="py-1 pr-3 text-right font-medium">Juros</th>
                  <th className="py-1 pr-3 text-right font-medium">Multas</th>
                  <th className="py-1 pr-3 text-right font-medium">Descontos</th>
                  <th className="py-1 pr-3 text-right font-medium">Lançamentos</th>
                  <th className="py-1 text-right font-medium">Já no caixa</th>
                </tr>
              </thead>
              <tbody>
                {resumo.empresas.map((e) => (
                  <tr key={e.empresa} className="border-t">
                    <td className="py-1.5 pr-3 font-medium">{e.nome}</td>
                    <td className="py-1.5 pr-3">
                      {e.diasLidos} de {resumo.diasNoMes}
                      {e.ultimaLeitura && <span className="block text-xs text-muted-foreground">última leitura {formatarDataHora(e.ultimaLeitura)}</span>}
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{formatarMoeda(e.juros)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{formatarMoeda(e.multa)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{formatarMoeda(e.desconto)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{e.linhas}</td>
                    <td className="py-1.5 text-right tabular-nums">{e.jaLancadas}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {resumo.semFilial.length > 0 && <p className="mt-3 text-amber-700">Departamento sem filial no portal: {resumo.semFilial.join(", ")}. Acerte o cadastro antes de lançar.</p>}
          {!resumo.completo ? (
            <p className="mt-3 text-muted-foreground">{rotuloCompetencia(mes)} ainda não foi lido inteiro no Omie. O robô lê de madrugada; o botão aparece quando os dois lados estiverem completos.</p>
          ) : resumo.aLancar === 0 ? (
            <p className="mt-3 text-muted-foreground">
              {totalLinhas ? `Tudo de ${rotuloCompetencia(mes)} já está no Caixa contábil.` : `Nenhum juro, multa ou desconto em ${rotuloCompetencia(mes)}.`}
            </p>
          ) : (
            resumo.semFilial.length === 0 && (
              <div className="mt-3">
                <ConfirmarAcao
                  titulo={`Lançar juros, multas e descontos de ${rotuloCompetencia(mes)}?`}
                  descricao={`Entram ${pluralizar(resumo.aLancar, "lançamento", "lançamentos")} no Caixa contábil, num lote só (dá para desfazer).${resumo.jaLancadas ? ` ${resumo.jaLancadas} já estão lá e ficam de fora.` : ""}`}
                  rotuloBotao={`Lançar ${pluralizar(resumo.aLancar, "lançamento", "lançamentos")}`}
                  action={lancarEncargos}
                  campos={{ mes }}
                />
              </div>
            )
          )}
        </>
      )}
    </section>
  );
}
