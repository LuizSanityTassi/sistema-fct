// Coleta do Click para o portal (só servidor): mês a mês, a venda por dia e loja, o aproveitamento, o mix por linha e a
// parte de cada vendedor do televendas sem o e-commerce (que a tela tira da loja e põe na central do tele, ver tele.ts);
// depois a foto do estoque. Grava pelas funções click_gravar_* (service_role) e anota a rodada em click_coletas.
import type { SupabaseClient } from "@supabase/supabase-js";
import { contar, dados, lerTudo, mensagemDoErro } from "@/lib/data/consulta";
import type { Database, Json } from "@/lib/supabase/types";
import { hojeBrasil } from "@/lib/validacao/datas";
import { consultarClick, dataDoClick, entrarClick, mesDoClick, numClick, tokenDoPainel, type CredenciaisClick, type TokenPainel } from "./api";
import { CENTRAIS_TELE_CLICK, chaveNomeClick, INICIO_TELE_CLICK } from "./tele";

type Cliente = SupabaseClient<Database>;

/** Quantos meses a tela mostra (24 + o atual): o robô completa o que faltar desse período. */
export const MESES_CLICK = 25;

const inicioDoMes = (iso: string) => `${iso.slice(0, 7)}-01`;
const mesesAntes = (mesIso: string, k: number) => {
  const t = Number(mesIso.slice(0, 4)) * 12 + Number(mesIso.slice(5, 7)) - 1 - k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}-01`;
};
const filialDe = (v: unknown) => {
  const n = Number(String(v ?? "").trim());
  return Number.isInteger(n) && n > 0 ? n : null;
};
const cent = (n: number) => Math.round(n * 100) / 100;

type DiaClick = { data: string; filial: number; venda: number; margem: number; desconto: number; clientes: number; itens: number; aprov_num: number | null };

/** Vendedor do tele: código do Trier e a central dele (código 'TLV-…' e o número da central na tela). */
type VendedorTele = { codigo: number; nome: string; centralCodigo: string; centralFilial: number };

/** A equipe do tele por nome do Click (só quem tem central com número na tela). */
async function equipeTeleClick(admin: Cliente): Promise<{ porNome: Map<string, VendedorTele>; erros: string[] }> {
  const [eq, centrais] = await Promise.all([
    admin.from("vendas_televendas_vendedores").select("vendedor_codigo, nome, equipe"),
    admin.from("branches").select("codigo, cidade").like("codigo", "TLV-%").eq("ativo", true).order("codigo"),
  ]);
  if (eq.error) throw new Error(`equipe do tele: ${eq.error.message}`);
  if (centrais.error) throw new Error(`centrais do tele: ${centrais.error.message}`);
  const porNome = new Map<string, VendedorTele>();
  const erros: string[] = [];
  for (const v of eq.data ?? []) {
    const c = (centrais.data ?? []).find((b) => b.cidade === v.equipe && CENTRAIS_TELE_CLICK[b.codigo]);
    if (!c) {
      erros.push(`${v.nome}: a equipe ${v.equipe} não tem central do tele com número no Click`);
      continue;
    }
    porNome.set(chaveNomeClick(v.nome), { codigo: v.vendedor_codigo, nome: v.nome, centralCodigo: c.codigo, centralFilial: CENTRAIS_TELE_CLICK[c.codigo] });
  }
  return { porNome, erros };
}

/** Parte da venda de cada vendedor do tele que NÃO é e-commerce, pelo Trier (o e-commerce da equipe fica na filial, como
 * nas Vendas). Chaves: 'data|filial|vendedor' (dia) e 'filial|vendedor' (mês). Sem venda no Trier, conta tudo. */
type FatorTele = { venda: number; clientes: number };
async function fatoresSemEcom(admin: Cliente, mes: string, codigos: number[]) {
  const dia = new Map<string, FatorTele>();
  const doMes = new Map<string, FatorTele>();
  if (!codigos.length) return { dia, doMes };
  const fim = mesesAntes(mes, -1);
  // linha que faltasse entraria com o e-commerce na central: ou vêm todas, ou o mês não é gravado
  const [vendas, filiais] = await Promise.all([
    lerTudo((de, ate) =>
      admin
        .from("vendas_vendedor_dia")
        .select("data, branch_id, vendedor_codigo, venda, ecom_venda, atendimentos, ecom_atendimentos")
        .in("vendedor_codigo", codigos)
        .gte("data", mes)
        .lt("data", fim)
        .order("data")
        .order("branch_id")
        .order("vendedor_codigo")
        .range(de, ate),
    ),
    dados(admin.from("branches").select("id, codigo")),
  ]).catch((e: unknown) => {
    throw new Error(`venda do tele no Trier: ${mensagemDoErro(e)}`, { cause: e });
  });
  const numero = new Map(filiais.map((b) => [b.id, /^F(\d{3})$/i.exec(b.codigo ?? "")?.[1]]));
  const somaMes = new Map<string, { v: number; e: number; a: number; ea: number }>();
  const fator = (total: number, ecom: number) => (total > 0 ? Math.min(1, Math.max(0, (total - ecom) / total)) : 1);
  for (const r of vendas) {
    const f = numero.get(r.branch_id);
    if (!f) continue;
    const filial = Number(f);
    dia.set(`${r.data}|${filial}|${r.vendedor_codigo}`, { venda: fator(Number(r.venda), Number(r.ecom_venda)), clientes: fator(Number(r.atendimentos), Number(r.ecom_atendimentos)) });
    const k = `${filial}|${r.vendedor_codigo}`;
    const t = somaMes.get(k) ?? { v: 0, e: 0, a: 0, ea: 0 };
    t.v += Number(r.venda);
    t.e += Number(r.ecom_venda);
    t.a += Number(r.atendimentos);
    t.ea += Number(r.ecom_atendimentos);
    somaMes.set(k, t);
  }
  for (const [k, t] of somaMes) doMes.set(k, { venda: fator(t.v, t.e), clientes: fator(t.a, t.ea) });
  return { dia, doMes };
}

/** O tele de um mês: a parte de cada vendedor da equipe por dia × loja e por loja × linha, sem o e-commerce. */
async function coletarTeleMes(admin: Cliente, cmv: TokenPainel, mes: string, equipe: Map<string, VendedorTele>) {
  const fatores = await fatoresSemEcom(admin, mes, [...new Set([...equipe.values()].map((v) => v.codigo))]);
  const filtro = { mes_atual: false, f_ano_mes: [mesDoClick(mes)] };
  const [dias, linhas] = await Promise.all([
    consultarClick(cmv, ["dt_movimento", "filial", "vendedor"], ["venda_liquida", "margem_bruta_rs", "valor_desconto", "qtd_clientes", "qtd_itens"], filtro),
    consultarClick(cmv, ["filial", "linha", "vendedor"], ["venda_liquida", "margem_bruta_rs", "valor_desconto", "qtd_itens"], filtro),
  ]);
  const achados = new Set<string>();
  const doTele = (nome: unknown) => {
    const v = equipe.get(chaveNomeClick(nome));
    if (v) achados.add(v.nome);
    return v;
  };
  const porDia = dias.flatMap((l) => {
    const v = doTele(l.vendedor);
    const d = dataDoClick(l.dt_movimento);
    const f = filialDe(l.filial);
    if (!v || !d || !f || !d.startsWith(mes.slice(0, 7))) return [];
    const k = fatores.dia.get(`${d}|${f}|${v.codigo}`) ?? { venda: 1, clientes: 1 };
    return [
      {
        data: d,
        filial: f,
        vendedor_codigo: v.codigo,
        vendedor_nome: String(l.vendedor ?? v.nome).trim(),
        central_filial: v.centralFilial,
        central_codigo: v.centralCodigo,
        venda: cent(numClick(l.venda_liquida) * k.venda),
        margem: cent(numClick(l.margem_bruta_rs) * k.venda),
        desconto: cent(numClick(l.valor_desconto) * k.venda),
        clientes: Math.round(numClick(l.qtd_clientes) * k.clientes),
        itens: Math.round(numClick(l.qtd_itens) * k.venda * 1000) / 1000,
      },
    ];
  });
  const porLinha = linhas.flatMap((l) => {
    const v = doTele(l.vendedor);
    const f = filialDe(l.filial);
    if (!v || !f) return [];
    const k = fatores.doMes.get(`${f}|${v.codigo}`)?.venda ?? 1;
    return [
      {
        filial: f,
        linha: String(l.linha ?? "").trim(),
        central_filial: v.centralFilial,
        central_codigo: v.centralCodigo,
        venda: cent(numClick(l.venda_liquida) * k),
        margem: cent(numClick(l.margem_bruta_rs) * k),
        desconto: cent(numClick(l.valor_desconto) * k),
        itens: Math.round(numClick(l.qtd_itens) * k * 1000) / 1000,
      },
    ];
  });
  // quem é da equipe e não apareceu no Click no mês (sem venda ou com o nome diferente)
  const semNome = [...equipe.values()].map((v) => v.nome).filter((n) => !achados.has(n));
  return { porDia, porLinha, semNome };
}

/** Um mês: venda por dia × loja (CMV e MB), aproveitamento por dia × loja (Painel de Bordo) e mix por loja × linha. */
async function coletarMes(cmv: TokenPainel, bordo: TokenPainel, mes: string) {
  const filtro = { mes_atual: false, f_ano_mes: [mesDoClick(mes)] };
  const [dias, aprov, linhas] = await Promise.all([
    consultarClick(cmv, ["dt_movimento", "filial"], ["venda_liquida", "margem_bruta_rs", "valor_desconto", "qtd_clientes", "qtd_itens"], filtro),
    consultarClick(bordo, ["dia", "filial"], ["bordo_aproveitamento", "bordo_qtde_clientes"], filtro),
    consultarClick(cmv, ["filial", "linha"], ["venda_liquida", "margem_bruta_rs", "valor_desconto", "qtd_itens"], filtro),
  ]);
  // aproveitamento é % (0–1) do dia na loja: guarda % × clientes para a tela somar e dividir pelos clientes
  const aprovPor = new Map<string, number>();
  for (const a of aprov) {
    const d = dataDoClick(a.dia);
    const f = filialDe(a.filial);
    if (!d || !f || a.bordo_aproveitamento === null || a.bordo_aproveitamento === undefined) continue;
    aprovPor.set(`${d}|${f}`, numClick(a.bordo_aproveitamento) * numClick(a.bordo_qtde_clientes));
  }
  const porDia: DiaClick[] = [];
  for (const l of dias) {
    const d = dataDoClick(l.dt_movimento);
    const f = filialDe(l.filial);
    if (!d || !f || !d.startsWith(mes.slice(0, 7))) continue;
    const ap = aprovPor.get(`${d}|${f}`);
    porDia.push({
      data: d,
      filial: f,
      venda: cent(numClick(l.venda_liquida)),
      margem: cent(numClick(l.margem_bruta_rs)),
      desconto: cent(numClick(l.valor_desconto)),
      clientes: Math.round(numClick(l.qtd_clientes)),
      itens: numClick(l.qtd_itens),
      aprov_num: ap === undefined ? null : Math.round(ap * 10_000) / 10_000,
    });
  }
  const porLinha = linhas
    .map((l) => ({ filial: filialDe(l.filial), linha: String(l.linha ?? "").trim(), venda: cent(numClick(l.venda_liquida)), margem: cent(numClick(l.margem_bruta_rs)), desconto: cent(numClick(l.valor_desconto)), itens: numClick(l.qtd_itens) }))
    .filter((l) => l.filial !== null);
  return { porDia, porLinha };
}

/** A foto mais recente do estoque (painel Excesso), por loja × linha × curva × tempo parado. */
async function coletarEstoque(excesso: TokenPainel) {
  const [linhas, dias] = await Promise.all([
    consultarClick(excesso, ["filial", "linha", "curva", "periodo_parado"], ["est_valor", "mediaf_valor", "perda", "exc_filial_valor", "qt_estoque"]),
    consultarClick(excesso, ["exc_data_dia"], ["est_valor"]),
  ]);
  const datas = dias.map((d) => dataDoClick(d.exc_data_dia)).filter((d): d is string => !!d).sort();
  const dataFoto = datas.at(-1) ?? hojeBrasil();
  const foto = linhas
    .map((l) => ({
      filial: filialDe(l.filial),
      linha: String(l.linha ?? "").trim(),
      curva: String(l.curva ?? "").trim(),
      faixa_parado: String(l.periodo_parado ?? "").trim(),
      estoque: cent(numClick(l.est_valor)),
      demanda: cent(numClick(l.mediaf_valor)),
      perda: cent(numClick(l.perda)),
      excesso: cent(numClick(l.exc_filial_valor)),
      qtd: numClick(l.qt_estoque),
    }))
    .filter((l) => l.filial !== null && (l.estoque || l.demanda || l.perda || l.excesso || l.qtd));
  return { dataFoto, foto };
}

export type ResultadoColetaClick = {
  /** O mês atual foi gravado: é o que o "Atualizado em" da tela promete. */
  ok: boolean;
  mensagem: string;
  meses: string[];
  /** Meses que ficaram para a próxima rodada porque o tempo acabou. */
  faltam: number;
  dias: number;
  linhas: number;
  estoque: number;
  dataFoto: string | null;
  /** O que era para vir e não veio. */
  erros: string[];
  /** Cadastro para acertar; não impede a busca. */
  avisos: string[];
  ms: number;
};

/**
 * Busca no Click e grava. Sem `refazerMeses`: o mês atual, o anterior e os meses (dos últimos 25) que ainda não têm
 * dados. Com `refazerMeses` = N: os N últimos meses de novo. Para pelo prazo e deixa o resto para a próxima rodada.
 */
export async function coletarClick(admin: Cliente, cred: CredenciaisClick, o: { refazerMeses?: number; estoque?: boolean; prazoMs?: number } = {}): Promise<ResultadoColetaClick> {
  const t0 = Date.now();
  const prazo = t0 + (o.prazoMs ?? 250_000);
  const { data: coleta, error: semRegistro } = await admin.from("click_coletas").insert({ resumo: { pedido: { refazerMeses: o.refazerMeses ?? null } } }).select("id").single();
  if (semRegistro) console.error("[click] não consegui registrar o começo da busca:", mensagemDoErro(semRegistro));
  const erros: string[] = [];
  const avisos: string[] = [];
  const atual = inicioDoMes(hojeBrasil());
  let faltam = 0;
  const meses: string[] = [];
  let dias = 0;
  let linhas = 0;
  let estoque = 0;
  let dataFoto: string | null = null;
  let carga: string | null = null;
  let mensagem = "";
  try {
    const sessao = await entrarClick(cred);
    const [cmv, bordo, excesso] = await Promise.all([tokenDoPainel(sessao, "cmv"), tokenDoPainel(sessao, "bordo"), tokenDoPainel(sessao, "excesso")]);
    carga = cmv.ultimaCarga;

    const todos = Array.from({ length: MESES_CLICK }, (_, k) => mesesAntes(atual, k));
    let fila: string[];
    if (o.refazerMeses && o.refazerMeses > 0) fila = todos.slice(0, Math.min(o.refazerMeses, MESES_CLICK));
    else {
      // os meses que já têm dados (um dia basta): pergunta mês a mês, é barato e não esbarra no limite de 1000 linhas
      try {
        const comDados = new Set<string>();
        await Promise.all(
          todos.map(async (m) => {
            if (await contar(admin.from("click_vendas_dia").select("data", { count: "exact", head: true }).gte("data", m).lt("data", mesesAntes(m, -1)))) comDados.add(m);
          }),
        );
        // e os meses (desde o início da separação do tele) em que o tele ainda não foi lido
        const comTele = new Set((await dados(admin.from("click_tele_meses").select("mes"))).map((t) => String(t.mes).slice(0, 10)));
        fila = todos.filter((m, i) => i < 2 || !comDados.has(m) || (m >= INICIO_TELE_CLICK && !comTele.has(m)));
      } catch (e) {
        // sem saber o que já tem, buscar tudo de novo ocuparia o Click à toa: ficam os dois meses de todo dia
        fila = todos.slice(0, 2);
        erros.push(`meses antigos: não consegui ver quais já foram lidos (${mensagemDoErro(e)})`);
      }
    }
    // sem a equipe (erro de leitura), o tele não é regravado e a loja fica como estava
    let equipe: Awaited<ReturnType<typeof equipeTeleClick>> | null = null;
    try {
      equipe = await equipeTeleClick(admin);
      for (const e of equipe.erros) avisos.push(`tele: ${e}`);
    } catch (e) {
      erros.push(`tele: ${mensagemDoErro(e)}`);
    }

    // a foto do estoque primeiro (é o que muda todo dia e é uma consulta só)
    if (o.estoque !== false) {
      try {
        const e = await coletarEstoque(excesso);
        const { data: n, error } = await admin.rpc("click_gravar_estoque", { p_data: e.dataFoto, p_linhas: e.foto as unknown as Json });
        if (error) throw new Error(error.message);
        estoque = Number(n ?? 0);
        dataFoto = e.dataFoto;
      } catch (e) {
        erros.push(`estoque: ${mensagemDoErro(e)}`);
      }
    }

    for (const [i, mes] of fila.entries()) {
      if (Date.now() > prazo) {
        faltam = fila.length - i;
        break;
      }
      try {
        const [r, tele] = await Promise.all([coletarMes(cmv, bordo, mes), equipe && mes >= INICIO_TELE_CLICK ? coletarTeleMes(admin, cmv, mes, equipe.porNome) : Promise.resolve(null)]);
        const { error } = await admin.rpc("click_gravar_mes", { p_mes: mes, p_dias: r.porDia as unknown as Json, p_linhas: r.porLinha as unknown as Json });
        if (error) throw new Error(error.message);
        if (tele) {
          const { error: e2 } = await admin.rpc("click_gravar_tele", { p_mes: mes, p_dias: tele.porDia as unknown as Json, p_linhas: tele.porLinha as unknown as Json, p_sem_nome: tele.semNome });
          if (e2) throw new Error(`tele: ${e2.message}`);
        }
        meses.push(mes);
        dias += r.porDia.length;
        linhas += r.porLinha.length;
      } catch (e) {
        erros.push(`${mesDoClick(mes)}: ${mensagemDoErro(e)}`);
      }
    }
    mensagem = `${meses.length} mês(es) do Click gravado(s)${estoque ? `, estoque de ${dataFoto?.split("-").reverse().join("/")}` : ""}${faltam ? `; faltaram ${faltam} (o tempo acabou, a próxima rodada continua)` : ""}${erros.length ? `. Não veio: ${erros.slice(0, 3).join("; ")}${erros.length > 3 ? ` e mais ${erros.length - 3}` : ""}` : ""}.`;
  } catch (e) {
    erros.push(mensagemDoErro(e));
    mensagem = `Não consegui buscar no Click: ${erros.at(-1)}`;
  }
  const ok = meses.includes(atual);
  const ms = Date.now() - t0;
  if (coleta) {
    const { error } = await admin
      .from("click_coletas")
      .update({ terminado_em: new Date().toISOString(), ok, mensagem, carga_click: carga, resumo: { meses, faltam, dias, linhas, estoque, dataFoto, erros: erros.slice(0, 20), avisos: avisos.slice(0, 20), ms } })
      .eq("id", coleta.id);
    if (error) console.error("[click] não consegui registrar o fim da busca:", mensagemDoErro(error));
  }
  return { ok, mensagem, meses, faltam, dias, linhas, estoque, dataFoto, erros, avisos, ms };
}
