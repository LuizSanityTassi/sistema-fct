// O que o banco já sabe de cada conta da conciliação (só servidor): as pendências dela e se há envio ativo à Omie.
//
// A mesma conta pode estar no banco com outra chave: o boleto da matriz leva a filial do título que casou, e o título sem boleto não
// tinha o fornecedor na chave até 22/12/2026. Por isso boleto é procurado pelo código, em qualquer filial, e título pelas duas chaves.
import type { SupabaseClient } from "@supabase/supabase-js";
import { dados, emLotes, FUNCAO_NAO_EXISTE, lerTudo } from "@/lib/data/consulta";
import type { Database, Json } from "@/lib/supabase/types";
import type { Linha } from "@/lib/tipos";
import { chaveSemFornecedor, codigoDaConta, contaDaChave, ehBoleto } from "./chave";
import { normalizarBarra } from "./duplicidade";
import { Motor } from "./motor";
import { Omie } from "./omie";
import { emParalelo } from "./paralelo";

type Cliente = SupabaseClient<Database>;
export type Pendencia = Linha<"conc_pendencias">;
type Resposta<T> = PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>;

/** `fornecedor` é o do Trier: só ele diz de quem é o título gravado com a chave antiga. */
export type Conta = { chave: string; fornecedor: string | null };

const CODIGOS_POR_VEZ = 500;
const CHAVES_POR_VEZ = 300;
const BARRAS_POR_VEZ = 200;
const AO_MESMO_TEMPO = 4;
const unicos = (l: string[]) => [...new Set(l)];

async function linhasDe<T>(consulta: Resposta<T>): Promise<T[]> {
  const { data, error } = await consulta;
  if (error) throw new Error(error.message, { cause: error });
  return data ?? [];
}

export const mesmoFornecedor = (a: string | null | undefined, b: string | null | undefined) => Motor.norm(a) === Motor.norm(b);

async function lerPorConta<T extends { chave: string; beneficiario: string | null }>(contas: Conta[], porCodigo: (codigos: string[], de: number, ate: number) => Resposta<T>, porChave: (chaves: string[]) => Resposta<T>): Promise<T[]> {
  const boletos = contas.filter((c) => ehBoleto(c.chave));
  const titulos = contas.filter((c) => !ehBoleto(c.chave));
  const chaves = titulos.flatMap((c) => [c.chave, chaveSemFornecedor(c.chave), Omie.chaveComFornecedor(c.chave, c.fornecedor)]);
  let achadas: T[] = [];
  try {
    achadas = (await emParalelo(emLotes(unicos(boletos.map((c) => codigoDaConta(c.chave))), CODIGOS_POR_VEZ), AO_MESMO_TEMPO, (lote) => lerTudo((de, ate) => porCodigo(lote, de, ate)))).flat();
  } catch (e) {
    if ((e as { cause?: { code?: string } }).cause?.code !== FUNCAO_NAO_EXISTE) throw e;
    // sem a migração 0351 o boleto só é achado com a filial de hoje na chave, como era antes
    chaves.push(...boletos.map((c) => c.chave));
  }
  const donos = new Map<string, string[]>();
  for (const c of titulos) donos.set(chaveSemFornecedor(c.chave), [...(donos.get(chaveSemFornecedor(c.chave)) ?? []), Motor.norm(c.fornecedor)]);
  const pedidas = new Set(contas.map((c) => c.chave));
  for (const lote of await emParalelo(emLotes(unicos(chaves), CHAVES_POR_VEZ), AO_MESMO_TEMPO, (l) => linhasDe(porChave(l))))
    for (const p of lote) {
      // chave antiga de título: só entra se for do mesmo fornecedor
      const daConta = ehBoleto(p.chave) || pedidas.has(p.chave) || p.chave.includes("~") || donos.get(p.chave)?.includes(Motor.norm(p.beneficiario));
      if (daConta) achadas.push(p);
    }
  return achadas;
}

/** Todas as pendências das contas. O mesmo boleto pode ter mais de uma, com filiais diferentes. */
export const pendenciasDasContas = (supabase: Cliente, contas: Conta[]) =>
  lerPorConta<Pendencia>(
    contas,
    (codigos, de, ate) => supabase.rpc("conc_pendencias_dos_codigos", { p_codigos: codigos }).select("*").order("chave").range(de, ate),
    (chaves) => supabase.from("conc_pendencias").select("*").in("chave", chaves),
  );

export type PendenciaDaConta = Pick<Pendencia, "chave" | "beneficiario" | "status" | "auto" | "motivo">;
const COLUNAS = "chave, beneficiario, status, auto, motivo";

/** Uma pendência para cada conta que a tela mostra: a da própria chave ou, se não houver, a que a mesma conta tem com outra chave. */
export async function pendenciaDeCadaConta(supabase: Cliente, contas: Conta[]): Promise<Map<string, PendenciaDaConta>> {
  const achadas = await lerPorConta<PendenciaDaConta>(
    contas,
    (codigos, de, ate) => supabase.rpc("conc_pendencias_dos_codigos", { p_codigos: codigos }).select(COLUNAS).order("chave").range(de, ate),
    (chaves) => supabase.from("conc_pendencias").select(COLUNAS).in("chave", chaves),
  );
  return escolherPendencias(contas, achadas);
}

const peso = { justificado: 3, em_analise: 2, pendente: 1, resolvido: 0 } as const;

export function escolherPendencias<T extends { chave: string; beneficiario: string | null; status: Pendencia["status"] }>(contas: Conta[], pendencias: T[]): Map<string, T> {
  const porChave = new Map(pendencias.map((p) => [p.chave, p]));
  const porBoleto = new Map<string, T>();
  for (const p of pendencias) {
    if (!ehBoleto(p.chave)) continue;
    const atual = porBoleto.get(codigoDaConta(p.chave));
    if (!atual || peso[p.status] > peso[atual.status]) porBoleto.set(codigoDaConta(p.chave), p);
  }
  const out = new Map<string, T>();
  for (const c of contas) {
    const antiga = porChave.get(chaveSemFornecedor(c.chave));
    const p =
      porChave.get(c.chave) ??
      (ehBoleto(c.chave) ? porBoleto.get(codigoDaConta(c.chave)) : (porChave.get(Omie.chaveComFornecedor(c.chave, c.fornecedor)) ?? (antiga && mesmoFornecedor(antiga.beneficiario, c.fornecedor) ? antiga : undefined)));
    if (p) out.set(c.chave, p);
  }
  return out;
}

// ---------- envios à Omie ----------

/** O que fica escrito na pendência que o envio fechou. Desfazer o envio reabre só as que têm um destes textos. */
export const MOTIVO_DO_ENVIO: Record<string, string> = { planilha: "Enviado ao Omie", api: "Lançado no Omie" };
export const MOTIVOS_DE_ENVIO = Object.values(MOTIVO_DO_ENVIO);
export const motivoDoEnvio = (via: string) => MOTIVO_DO_ENVIO[via] ?? MOTIVO_DO_ENVIO.planilha;

type Decisao = { status?: Pendencia["status"]; auto?: boolean; motivo?: string | null; decidido_por?: string | null; decidido_em?: string | null; regra_id?: string | null; historico?: Json };

/** A pendência fechada porque a conta está na Omie (`por`: quem enviou, quando a baixa acontece na hora do envio). */
export function fecharPorEnvio<P extends Decisao>(p: P, motivo: string, agora: string, por: string | null = null): P {
  const historico = [...((p.historico as Json[] | null | undefined) ?? []), { status: "resolvido", quando: agora, por: "sistema", motivo }];
  return { ...p, status: "resolvido", auto: true, motivo, decidido_por: por, decidido_em: agora, regra_id: null, historico };
}

/**
 * Contas com envio registrado e não desfeito: conta → por onde foi ("planilha" ou "api"). Boleto é achado pelo código de barras,
 * qualquer que seja a filial com que subiu. A conta é a de contaDaChave.
 */
export async function enviosAtivos(supabase: Cliente, contas: (Conta & { barra: string | null })[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const barras = new Map<string, string>();
  const titulos = new Map<string, Conta[]>();
  for (const c of contas) {
    const barra = normalizarBarra(c.barra);
    if (barra) barras.set(barra, contaDaChave(c.chave));
    if (!ehBoleto(c.chave)) for (const k of unicos([c.chave, chaveSemFornecedor(c.chave)])) titulos.set(k, [...(titulos.get(k) ?? []), c]);
  }
  const chaves = unicos([...contas.filter((c) => ehBoleto(c.chave)).map((c) => c.chave), ...titulos.keys()]);
  const [porBarra, porChave] = await Promise.all([
    emParalelo(emLotes([...barras.keys()], BARRAS_POR_VEZ), AO_MESMO_TEMPO, (lote) => dados(supabase.from("conc_enviados_omie").select("barra, via").in("barra", lote).is("desfeito_em", null))),
    emParalelo(emLotes(chaves, CHAVES_POR_VEZ), AO_MESMO_TEMPO, (lote) => dados(supabase.from("conc_enviados_omie").select("chave, beneficiario, via").in("chave", lote).is("desfeito_em", null))),
  ]);
  for (const e of porBarra.flat()) if (e.barra && barras.has(e.barra)) out.set(barras.get(e.barra)!, e.via);
  for (const e of porChave.flat()) {
    if (ehBoleto(e.chave)) out.set(contaDaChave(e.chave), e.via);
    // o envio guarda até 80 letras do nome
    else for (const c of titulos.get(e.chave) ?? []) if (c.chave === e.chave || mesmoFornecedor(e.beneficiario, c.fornecedor?.slice(0, 80))) out.set(contaDaChave(c.chave), e.via);
  }
  return out;
}
