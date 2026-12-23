// Leitura das coletas (só servidor): abre o Excel guardado em vendas_coletas, passa pelo leitor do relatório e troca
// os números daquele dia (ou mês, no caso dos vendedores por grupo) nas tabelas de vendas. Ler de novo a mesma
// coleta dá o mesmo resultado; a coleta mais nova de um período é a que vale.
import type { SupabaseClient } from "@supabase/supabase-js";
import * as XLSX from "xlsx";
import type { RelatorioVendas } from "@/lib/conciliacao/trier-robo";
import { dados, FUNCAO_NAO_EXISTE, lerTudo, mensagemDoErro } from "@/lib/data/consulta";
import type { Database, Json } from "@/lib/supabase/types";
import { lerCmvAgrupado, lerReceitaPorFilial, lerTeleFilial, lerVendasEcommerce, lerVendasPorData, lerVendasPorVendedor, lerVendedorGrupo, LeituraErro, type Matriz } from "./leitores";

type Cliente = SupabaseClient<Database>;

/** Laboratórios guardados dia a dia (os outros só entram no total): a marca própria Fortvigor. */
export const LABORATORIOS_ACOMPANHADOS = /FORTVIGOR/i;

export type ColetaParaLer = { id: string; relatorio: string; de: string; ate: string; arquivo_b64: string | null };
/** `avisos`: o que quem usa precisa saber mesmo com a leitura certa (valor da DRE que foi trocado). */
export type ResultadoLeitura = { linhas: number; filiaisDesconhecidas: number[]; avisos: string[] };

/** Número da filial no Trier → branch_id (F002 → 2). */
export async function mapaFiliaisTrier(client: Cliente) {
  const { data, error } = await client.from("branches").select("id, codigo");
  if (error) throw new Error(error.message);
  const mapa = new Map<number, string>();
  for (const b of data ?? []) {
    const m = /^F(\d+)$/i.exec(b.codigo.trim());
    if (m) mapa.set(Number(m[1]), b.id);
  }
  return mapa;
}

export function matrizDe(b64: string): Matriz {
  const wb = XLSX.read(Buffer.from(b64, "base64"), { type: "buffer" });
  return XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null, blankrows: false });
}

const cent = (v: number) => Math.round(v * 100) / 100;

/** Soma as linhas com a mesma chave (o Trier às vezes repete um grupo ou vendedor dentro da filial). */
function somar<T extends Record<string, unknown>>(linhas: T[], chave: (l: T) => string, campos: (keyof T)[]) {
  const mapa = new Map<string, T>();
  for (const l of linhas) {
    const k = chave(l);
    const ja = mapa.get(k);
    if (!ja) mapa.set(k, { ...l });
    else for (const c of campos) (ja[c] as number) = cent((ja[c] as number) + (l[c] as number));
  }
  return [...mapa.values()];
}

async function emLotes<T>(linhas: T[], gravar: (lote: T[]) => PromiseLike<{ error: { message: string } | null }>) {
  for (let i = 0; i < linhas.length; i += 500) {
    const { error } = await gravar(linhas.slice(i, i + 500));
    if (error) throw new Error(error.message);
  }
}

const checar = ({ error }: { error: { message: string } | null }) => {
  if (error) throw new Error(error.message);
};

/** Filiais que ficam fora da receita da DRE em um mês (mesma regra das outras contas daquele mês). */
const FORA_DA_DRE: Record<string, (filial: number) => boolean> = { "2026-09": (f) => (f >= 200 && f < 300) || (f >= 500 && f < 600) };

/** O que a gravação do mês na DRE fez com os valores que não eram do Trier. O banco só conta isso a partir da migração 0330. */
function avisosDaDre(oque: string, competencia: string, resultado: Json): string[] {
  const { trocados = 0, mantidos = 0 } = (resultado ?? {}) as { trocados?: number; mantidos?: number };
  const mes = `${oque} de ${competencia.slice(5, 7)}/${competencia.slice(0, 4)} na DRE`;
  const troca = trocados === 1 ? "1 valor que já estava lançado (digitado, do Omie ou da planilha) foi trocado pelo do Trier; o de antes está em Auditoria" : `${trocados} valores que já estavam lançados (digitados, do Omie ou da planilha) foram trocados pelos do Trier; os de antes estão em Auditoria`;
  const mantido = mantidos === 1 ? "1 valor digitado ficou como estava" : `${mantidos} valores digitados ficaram como estavam`;
  return [...(trocados ? [`${mes}: ${troca}.`] : []), ...(mantidos ? [`${mes}: ${mantido}.`] : [])];
}

const DIARIOS: RelatorioVendas[] = ["filiais", "grupos", "laboratorios", "atendimentos", "tele_entrega", "ecommerce", "tele_filial"];

/** Lê uma coleta e grava os números. Lança LeituraErro quando o Excel não tem o formato esperado. */
export async function lerColeta(client: Cliente, coleta: ColetaParaLer, filiais: Map<number, string>): Promise<ResultadoLeitura> {
  if (!coleta.arquivo_b64) throw new LeituraErro("o Excel desta busca já foi apagado");
  const rel = coleta.relatorio as RelatorioVendas;
  if (DIARIOS.includes(rel) && coleta.de !== coleta.ate) throw new LeituraErro("relatório diário com período de mais de um dia");
  const m = matrizDe(coleta.arquivo_b64);
  const desconhecidas = new Set<number>();
  const branch = (filial: number) => {
    const id = filiais.get(filial);
    if (!id) desconhecidas.add(filial);
    return id;
  };
  const data = coleta.de;
  const doDia = { data, coleta_id: coleta.id };
  let linhas = 0;
  let avisos: string[] = [];
  const marcarLida = async (n: number) => checar(await client.from("vendas_coletas").update({ lido_em: new Date().toISOString(), linhas: n, erro: null }).eq("id", coleta.id));
  /**
   * Troca os números do período. vendas_trocar (migração 0310) apaga, grava e marca a busca como lida numa transação só: se algo falhar,
   * os números antigos continuam. `emPartes` é o jeito de antes, em chamadas separadas, para o banco que ainda não tem a função.
   */
  const trocar = async (rows: Json[], emPartes: () => Promise<void>) => {
    const { data: gravadas, error } = await client.rpc("vendas_trocar", { p_coleta: coleta.id, p_linhas: rows });
    if (!error) return gravadas;
    if (error.code !== FUNCAO_NAO_EXISTE) throw new Error(error.message, { cause: error });
    await emPartes();
    await marcarLida(rows.length);
    return rows.length;
  };

  if (rel === "filiais") {
    const rows = lerVendasPorData(m).flatMap((f) => {
      const branch_id = branch(f.filial);
      return branch_id ? [{ branch_id, atendimentos: f.atendimentos, itens: f.itens, unidades: f.unidades, valor_bruto: f.valorBruto, desconto: f.desconto, venda: f.venda }] : [];
    });
    linhas = await trocar(rows, async () => {
      checar(await client.from("vendas_filial_dia").delete().eq("data", data));
      await emLotes(rows, (l) => client.from("vendas_filial_dia").insert(l.map((r) => ({ ...r, ...doDia }))));
    });
  } else if (rel === "grupos" || rel === "laboratorios") {
    const lidas = lerCmvAgrupado(m).filter((l) => rel === "grupos" || LABORATORIOS_ACOMPANHADOS.test(l.nome));
    const rows = somar(
      lidas.flatMap((l) => {
        const branch_id = branch(l.filial);
        return branch_id ? [{ branch_id, codigo: l.codigo, nome: l.nome, quantidade: l.quantidade, venda: l.venda, custo: l.custo }] : [];
      }),
      (l) => `${l.branch_id}|${l.codigo}`,
      ["quantidade", "venda", "custo"],
    );
    if (rel === "grupos") {
      const grupos = rows.map(({ codigo, nome, ...r }) => ({ ...r, grupo_codigo: codigo, grupo_nome: nome }));
      linhas = await trocar(grupos, async () => {
        checar(await client.from("vendas_grupo_dia").delete().eq("data", data));
        await emLotes(grupos, (l) => client.from("vendas_grupo_dia").insert(l.map((r) => ({ ...r, ...doDia }))));
      });
    } else {
      const laboratorios = rows.map(({ codigo, nome, ...r }) => ({ ...r, laboratorio_codigo: codigo, laboratorio_nome: nome }));
      linhas = await trocar(laboratorios, async () => {
        checar(await client.from("vendas_laboratorio_dia").delete().eq("data", data));
        await emLotes(laboratorios, (l) => client.from("vendas_laboratorio_dia").insert(l.map((r) => ({ ...r, ...doDia }))));
      });
    }
  } else if (rel === "atendimentos" || rel === "tele_entrega") {
    const rows = somar(
      lerVendasPorVendedor(m).flatMap((v) => {
        const branch_id = branch(v.filial);
        return branch_id ? [{ branch_id, vendedor_codigo: v.vendedor, vendedor_nome: v.vendedorNome, atendimentos: v.atendimentos, venda: v.venda, custo: v.custo }] : [];
      }),
      (l) => `${l.branch_id}|${l.vendedor_codigo}`,
      ["atendimentos", "venda", "custo"],
    );
    const tele = rel === "tele_entrega";
    const partes = rows.map(({ atendimentos, venda, custo, ...r }) => ({ ...r, ...(tele ? { tele_atendimentos: atendimentos, tele_venda: venda, tele_custo: custo } : { atendimentos, venda, custo }) }));
    linhas = await trocar(partes, async () => {
      // zera a parte deste relatório no dia e grava por cima; a outra parte (geral × tele) fica como está
      checar(await client.from("vendas_vendedor_dia").update(tele ? { tele_atendimentos: 0, tele_venda: 0, tele_custo: 0 } : { atendimentos: 0, venda: 0, custo: 0 }).eq("data", data));
      await emLotes(partes, (l) => client.from("vendas_vendedor_dia").upsert(l.map((r) => ({ ...r, ...doDia })), { onConflict: "branch_id,data,vendedor_codigo" }));
      checar(await client.from("vendas_vendedor_dia").delete().eq("data", data).eq("atendimentos", 0).eq("venda", 0).eq("tele_atendimentos", 0).eq("tele_venda", 0).eq("ecom_venda", 0));
    });
  } else if (rel === "tele_filial") {
    // tele-entrega de cada filial (sem o cartão 30 e sem a central de televendas): a soma do líquido das vendas do dia
    const rows = somar(
      lerTeleFilial(m).flatMap((v) => {
        const branch_id = branch(v.filial);
        return branch_id ? [{ branch_id, venda: v.venda, atendimentos: v.atendimentos }] : [];
      }),
      (l) => l.branch_id,
      ["venda", "atendimentos"],
    );
    linhas = await trocar(rows, async () => {
      checar(await client.from("vendas_tele_filial_dia").delete().eq("data", data));
      await emLotes(rows, (l) => client.from("vendas_tele_filial_dia").insert(l.map((r) => ({ ...r, ...doDia }))));
    });
  } else if (rel === "vendedores") {
    if (!coleta.de.endsWith("-01") || coleta.ate.slice(0, 7) !== coleta.de.slice(0, 7)) throw new LeituraErro("o relatório de vendedores por grupo precisa ir do dia 1 até um dia do mesmo mês");
    const rows = somar(
      lerVendedorGrupo(m).flatMap((v) => {
        const branch_id = branch(v.filial);
        return branch_id ? [{ branch_id, vendedor_codigo: v.vendedor, vendedor_nome: v.vendedorNome, grupo_codigo: v.grupo, grupo_nome: v.grupoNome, quantidade: v.quantidade, desconto: v.desconto, custo: v.custo, venda: v.venda }] : [];
      }),
      (l) => `${l.branch_id}|${l.vendedor_codigo}|${l.grupo_codigo}`,
      ["quantidade", "desconto", "custo", "venda"],
    );
    linhas = await trocar(rows, async () => {
      checar(await client.from("vendas_vendedor_grupo_mes").delete().eq("mes", coleta.de));
      await emLotes(rows, (l) => client.from("vendas_vendedor_grupo_mes").insert(l.map((r) => ({ ...r, mes: coleta.de, lido_ate: coleta.ate, coleta_id: coleta.id }))));
    });
  } else if (rel === "ecommerce") {
    // venda e-commerce de cada vendedor no dia (sai do televendas): zera a parte e-commerce do dia e grava por cima
    const rows = somar(
      lerVendasEcommerce(m).flatMap((v) => {
        const branch_id = branch(v.filial);
        return branch_id ? [{ branch_id, vendedor_codigo: v.vendedor, ecom_venda: v.venda, ecom_atendimentos: v.atendimentos }] : [];
      }),
      (l) => `${l.branch_id}|${l.vendedor_codigo}`,
      ["ecom_venda", "ecom_atendimentos"],
    );
    linhas = await trocar(rows, async () => {
      checar(await client.from("vendas_vendedor_dia").update({ ecom_venda: 0, ecom_atendimentos: 0 }).eq("data", data).neq("ecom_venda", 0));
      for (const { branch_id, vendedor_codigo, ...ecom } of rows) {
        // a linha do vendedor no dia vem do relatório por vendedor (que traz o nome); só completa a parte e-commerce
        const feitas = await dados(client.from("vendas_vendedor_dia").update(ecom).eq("branch_id", branch_id).eq("data", data).eq("vendedor_codigo", vendedor_codigo).select("vendedor_codigo"));
        if (!feitas.length) checar(await client.from("vendas_vendedor_dia").insert({ branch_id, vendedor_codigo, ...ecom, ...doDia, vendedor_nome: `VENDEDOR ${vendedor_codigo}` }));
      }
    });
  } else if (rel === "receita") {
    // receita do mês fechado → "Vendas de mercadorias" da DRE, uma linha por filial, na empresa de cada filial. Só grava
    // se o mês for inteiro, as contas do relatório baterem e toda filial do Trier existir no portal (nada pela metade).
    const [a, mm] = coleta.de.split("-").map(Number);
    const fimMes = new Date(Date.UTC(a, mm, 0)).toISOString().slice(0, 10);
    if (!coleta.de.endsWith("-01") || coleta.ate !== fimMes) throw new LeituraErro("a receita da DRE precisa ser do mês inteiro (dia 1 ao último dia)");
    const { filiais: lidas, totalGeral } = lerReceitaPorFilial(m);
    const semCadastro = lidas.filter((f) => !filiais.get(f.filial));
    if (semCadastro.length) throw new LeituraErro(`filial do Trier sem cadastro no portal: ${semCadastro.map((f) => `${f.filial} ${f.nome}`).join(", ")}; nada foi gravado na DRE`);
    // set/2026 ficou sem Itajaí (F2xx) e Blumenau (F5xx) na DRE, a pedido do Luiz (migração 0110): a receita segue igual
    const fora = FORA_DA_DRE[coleta.de.slice(0, 7)];
    // custo = "Total Vlr. Custo" (custo gerencial) da filial → "Custo das mercadorias" da DRE (pedido do Luiz, 10/11/2026)
    const valores = lidas.filter((f) => !fora?.(f.filial)).map((f) => ({ branch_id: filiais.get(f.filial)!, valor: f.venda, custo: f.custo }));
    if (valores.some((v) => v.valor > 0) && !valores.some((v) => v.custo > 0)) throw new LeituraErro("o relatório veio sem custo em todas as filiais; nada foi gravado na DRE");
    const { data: gravado, error } = await client.rpc("dre_receita_trier_gravar", { p_competencia: coleta.de, p_valores: valores, p_arquivo: `Trier: Vendas Produtos ${coleta.de.slice(0, 7)} (robô, total ${totalGeral.toFixed(2)})` });
    if (error) throw new LeituraErro(`DRE: ${error.message}`);
    avisos = avisosDaDre("Venda e custo", coleta.de, gravado);
    linhas = valores.length;
    await marcarLida(linhas);
  } else if (rel === "devolucoes") {
    // devoluções do mês fechado (Vendas Produtos com a seleção "Devoluções") → "(-) Devoluções" da DRE, uma linha por
    // filial, na empresa de cada filial. Mesmas travas da receita: mês inteiro, contas batendo, toda filial cadastrada.
    const [a, mm] = coleta.de.split("-").map(Number);
    const fimMes = new Date(Date.UTC(a, mm, 0)).toISOString().slice(0, 10);
    if (!coleta.de.endsWith("-01") || coleta.ate !== fimMes) throw new LeituraErro("as devoluções da DRE precisam ser do mês inteiro (dia 1 ao último dia)");
    const { filiais: lidas, totalGeral } = lerReceitaPorFilial(m);
    const semCadastro = lidas.filter((f) => !filiais.get(f.filial));
    if (semCadastro.length) throw new LeituraErro(`filial do Trier sem cadastro no portal: ${semCadastro.map((f) => `${f.filial} ${f.nome}`).join(", ")}; nada foi gravado na DRE`);
    const fora = FORA_DA_DRE[coleta.de.slice(0, 7)];
    // custo das devoluções = "Total Vlr. Custo" da filial → soma no "Crédito CMV" da DRE (pedido do Luiz, 10/11/2026)
    const valores = lidas.filter((f) => !fora?.(f.filial)).map((f) => ({ branch_id: filiais.get(f.filial)!, valor: Math.abs(f.venda), custo: Math.abs(f.custo) }));
    if (valores.some((v) => v.valor > 0) && !valores.some((v) => v.custo > 0)) throw new LeituraErro("o relatório de devoluções veio sem custo em todas as filiais; nada foi gravado na DRE");
    const { data: gravado, error } = await client.rpc("dre_devolucoes_trier_gravar", { p_competencia: coleta.de, p_valores: valores, p_arquivo: `Trier: Vendas Produtos (devoluções) ${coleta.de.slice(0, 7)} (robô, total ${totalGeral.toFixed(2)})` });
    if (error) throw new LeituraErro(`DRE: ${error.message}`);
    avisos = avisosDaDre("Devoluções", coleta.de, gravado);
    linhas = valores.length;
    await marcarLida(linhas);
  } else throw new LeituraErro(`relatório desconhecido: ${coleta.relatorio}`);

  return { linhas, filiaisDesconhecidas: [...desconhecidas].sort((a, b) => a - b), avisos };
}

/**
 * Lê a coleta e, se der erro, anota na própria coleta (o Excel continua guardado para ler de novo). A que já tinha sido lida continua
 * marcada como lida: os números dela não saíram das tabelas.
 */
export async function lerColetaAnotando(client: Cliente, coleta: ColetaParaLer, filiais: Map<number, string>) {
  try {
    return { ...(await lerColeta(client, coleta, filiais)), erro: null };
  } catch (e) {
    const erro = `leitura: ${mensagemDoErro(e)}`;
    const { error } = await client.from("vendas_coletas").update({ erro }).eq("id", coleta.id);
    if (error) console.error("[vendas] não consegui anotar o erro de leitura:", mensagemDoErro(error));
    return { linhas: 0, filiaisDesconhecidas: [], avisos: [], erro };
  }
}

export type ExcelGuardado = { id: string; relatorio: string; de: string; ate: string; coletado_em: string; erro: string | null; parcial: boolean };

/** O que uma busca troca nas tabelas: o dia de um relatório ou, nos vendedores por grupo, o mês inteiro (vá até o dia que for). */
const trocaDe = (c: { relatorio: string; de: string; ate: string }) => (c.relatorio === "vendedores" ? `vendedores|${c.de}` : `${c.relatorio}|${c.de}|${c.ate}`);
const maisNova = (a: { ate: string; coletado_em: string }, b: { ate: string; coletado_em: string }) => (a.ate === b.ate ? Date.parse(a.coletado_em) > Date.parse(b.coletado_em) : a.ate > b.ate);

/**
 * Os Excel guardados que ainda valem, do mais novo para o mais antigo: só a última busca de cada relatório e período. Fica de fora o que
 * já foi substituído por outra busca lida (ou sem movimento), para número velho não entrar por cima do novo.
 */
export async function excelGuardados(client: Cliente, o: { soNaoLidos: boolean; relatorios?: readonly string[] }): Promise<ExcelGuardado[]> {
  const guardados = await lerTudo((a, b) => {
    let q = client.from("vendas_coletas").select("id, relatorio, de, ate, coletado_em, erro, parcial").eq("status", "ok").not("arquivo_b64", "is", null);
    if (o.soNaoLidos) q = q.is("lido_em", null);
    if (o.relatorios) q = q.in("relatorio", [...o.relatorios]);
    return q.order("coletado_em", { ascending: false }).order("id").range(a, b);
  });
  if (!guardados.length) return [];
  const datas = guardados.map((c) => c.de).sort();
  const prontas = await lerTudo((a, b) =>
    client
      .from("vendas_coletas")
      .select("id, relatorio, de, ate, coletado_em, status, lido_em")
      .in("status", ["ok", "vazio"])
      .in("relatorio", [...new Set(guardados.map((c) => c.relatorio))])
      .gte("de", datas[0])
      .lte("de", datas[datas.length - 1])
      .order("id")
      .range(a, b),
  );
  const vale = new Map<string, { id: string; ate: string; coletado_em: string }>();
  for (const c of [...guardados, ...prontas.filter((p) => p.lido_em || p.status === "vazio")]) {
    const atual = vale.get(trocaDe(c));
    if (!atual || maisNova(c, atual)) vale.set(trocaDe(c), c);
  }
  return guardados.filter((c) => vale.get(trocaDe(c))?.id === c.id);
}

/** Lê Excel já guardados, sem ir ao Trier, até o prazo. `parou` é o último lido quando o tempo acabou antes do fim. */
export async function lerGuardados(client: Cliente, guardados: ExcelGuardado[], prazoMs: number) {
  const fim = Date.now() + prazoMs;
  const erros: string[] = [];
  const avisos: string[] = [];
  let lidas = 0;
  let feitos = 0;
  if (guardados.length) {
    const filiais = await mapaFiliaisTrier(client);
    for (const c of guardados) {
      if (feitos && Date.now() > fim) break;
      const { arquivo_b64 } = await dados(client.from("vendas_coletas").select("arquivo_b64").eq("id", c.id).single());
      const r = await lerColetaAnotando(client, { id: c.id, relatorio: c.relatorio, de: c.de, ate: c.ate, arquivo_b64 }, filiais);
      if (r.erro) erros.push(`${c.relatorio} ${c.de}: ${r.erro}`);
      else lidas++;
      avisos.push(...r.avisos);
      feitos++;
    }
  }
  const faltam = guardados.length - feitos;
  return { lidas, erros, avisos, faltam, parou: faltam ? { coletado_em: guardados[feitos - 1].coletado_em, id: guardados[feitos - 1].id } : null };
}

/**
 * Lê de novo os Excel guardados, um por relatório e período, do mais novo para o mais antigo. Como só o último de cada período é lido,
 * parar no meio não deixa número velho valendo. `depoisDe` continua de onde a rodada anterior parou.
 */
export async function relerColetas(client: Cliente, o: { soNaoLidas: boolean; prazoMs: number; depoisDe?: { coletado_em: string; id: string } | null }) {
  const comeco = Date.now();
  const todos = await excelGuardados(client, { soNaoLidos: o.soNaoLidas });
  const ponto = o.depoisDe;
  const resto = ponto ? todos.filter((c) => c.coletado_em < ponto.coletado_em || (c.coletado_em === ponto.coletado_em && c.id > ponto.id)) : todos;
  return { total: resto.length, ...(await lerGuardados(client, resto, o.prazoMs - (Date.now() - comeco))) };
}
