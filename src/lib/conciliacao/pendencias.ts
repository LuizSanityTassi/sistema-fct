// O que acontece com as pendências depois de uma conciliação (puro: não lê nem grava nada; quem grava é o serviço).
//
// Cada conta tem uma pendência só. Boleto é o código de barras: quando ele troca de filial (o da matriz leva a filial do título que
// casou), a pendência vai junto, com a decisão, o responsável e o histórico. Título sem boleto é filial + documento + fornecedor.
//
// O que vale, nesta ordem: a decisão de uma pessoa; a conta já estar na Omie (envio ativo); a regra automática; o que a conciliação
// acabou de ver. Pendência que só tinha conciliado sozinha volta a abrir quando o problema reaparece; a que foi enviada, não.
import type { Json } from "@/lib/supabase/types";
import type { Inserir } from "@/lib/tipos";
import { chaveSemFornecedor, codigoDaConta, contaDaChave, ehBoleto } from "./chave";
import { Motor } from "./motor";
import { Omie, type GruposOmie } from "./omie";
import { alvoDeItem, aplicarDecisao, contarUso, decidirPendencia, motivoDaRegra, primeiraRegra, type AlvoRegra, type Regra, type StatusRegra, type Uso } from "./regras";
import { PROBLEMAS, pendenciaAberta } from "./rotulos";
import { fecharPorEnvio, mesmoFornecedor, MOTIVOS_DE_ENVIO, motivoDoEnvio, type Conta, type Pendencia } from "./situacao";

type Gravar = Inserir<"conc_pendencias">;
type Entrada = { status: string; quando: string; por: string; motivo: string };

/** Conta com problema nesta rodada. */
export type ContaVista = { dados: Omit<Gravar, "status">; alvo: AlvoRegra; barra: string | null };

const GRUPOS: (keyof GruposOmie)[] = ["exatos", "aproximados", "soTrier", "soDDA"];
const COM_PROBLEMA = new Set<string>(PROBLEMAS);
const isoDia = (n: number | null | undefined) => (n == null ? null : new Date(n * 86_400_000).toISOString().slice(0, 10));
const r2 = (v: number) => Math.round(v * 100) / 100;
const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Separa o resultado do motor em contas com problema e contas (e títulos) que bateram. */
export function contasDaRodada(grupos: GruposOmie, filiais: { porFilial: Map<number, { id: string | null }> }, conciliacaoId: string, agora: string) {
  const vistas: ContaVista[] = [];
  const bateram: Conta[] = [];
  for (const k of GRUPOS) {
    for (const it of grupos[k]) {
      const chave = Omie.chave(it);
      const d = it.d;
      const t = it.ts[0];
      // título que antes ficou "só no Trier" e agora está num boleto: a pendência dele tem a chave do título (TR…), e não a do
      // boleto (DDA…). Sem isto ela nunca era baixada e ficava aberta para sempre.
      if (d) for (const x of it.ts) bateram.push({ chave: Omie.chave({ ...it, d: null, ts: [x] }), fornecedor: x.forn });
      const problema = k === "soDDA" ? "SO_DDA" : k === "soTrier" ? (it.resultado === "SO_TRIER" ? "SO_TRIER" : null) : COM_PROBLEMA.has(it.resultado) ? it.resultado : null;
      if (!problema) {
        if (k !== "soTrier") bateram.push({ chave, fornecedor: t?.forn ?? null });
        continue;
      }
      const somaTrier = it.ts.reduce((s, x) => s + x.valor, 0);
      const detalhe =
        problema === "VALOR" && d && t
          ? `Boleto ${moeda(d.valor)} × Trier ${moeda(somaTrier)}`
          : problema === "FILIAL" && t
            ? `Título do Trier na filial ${t.fil}`
            : problema === "DATA" && d && t
              ? `Boleto vence ${Motor.dtxt(d.venc)} × Trier ${Motor.dtxt(t.venc)}`
              : d?.deParaFornecedor
                ? `Fornecedor real: ${d.deParaFornecedor}`
                : "";
      const fil = Omie.filialDe(it);
      vistas.push({
        alvo: alvoDeItem(it, problema),
        barra: d?.barra ?? null,
        dados: {
          chave,
          problema,
          filial: fil,
          branch_id: fil != null ? (filiais.porFilial.get(fil)?.id ?? null) : null,
          beneficiario: d ? d.nome : (t?.forn ?? null),
          cnpj: d ? Motor.cnpjFmt(d.doc) : null,
          documento: it.ts.length ? it.ts.map((x) => x.doc).join(", ") : (d?.numdoc ?? null),
          valor: r2(d ? d.valor : (t?.valor ?? 0)),
          vencimento: isoDia(d ? d.venc : t?.venc),
          detalhe: ((d?.alerta ? `ALERTA: ${d.alerta} · ` : "") + detalhe) || null,
          conciliacao_id: conciliacaoId,
          visto_em: agora,
        },
      });
    }
  }
  return { vistas, bateram };
}

const historicoDe = (p: { historico?: Json }) => (p.historico as Entrada[] | null | undefined) ?? [];
const AUTOMATICO = new Set(["sistema", "regra"]);

/** Quando uma pessoa pôs a pendência na situação em que ela está; null se foi o sistema ou uma regra. */
function decididaPorPessoa(p: Pendencia): string | null {
  if (p.status === "resolvido" || p.status === "justificado") return p.auto ? null : (p.decidido_em ?? p.visto_em);
  const h = historicoDe(p);
  let i = h.length - 1;
  while (i > 0 && h[i].status === h[i - 1].status) i--; // atribuir a alguém não muda a situação
  return i >= 0 && !AUTOMATICO.has(h[i].por) ? h[i].quando : null;
}

/** Junta as pendências da mesma conta numa só: vale a decisão mais nova de uma pessoa; sem ela, a que já tinha a chave de hoje. */
function juntar(daChave: Pendencia | undefined, outras: Pendencia[]) {
  const todas = daChave ? [daChave, ...outras] : outras;
  if (!todas.length) return null;
  const dePessoa = todas.map((p) => ({ p, quando: decididaPorPessoa(p) })).filter((x) => x.quando !== null).sort((a, b) => b.quando!.localeCompare(a.quando!))[0]?.p;
  const vale = dePessoa ?? daChave ?? todas.find((p) => pendenciaAberta(p.status)) ?? todas[0];
  const comResponsavel = vale.responsavel ? vale : (todas.find((p) => p.responsavel) ?? vale);
  const pendencia: Pendencia = {
    ...vale,
    responsavel: comResponsavel.responsavel,
    atribuido_em: comResponsavel.atribuido_em,
    criado_em: todas.map((p) => p.criado_em).sort()[0],
    historico: todas.length === 1 ? vale.historico : todas.flatMap(historicoDe).sort((a, b) => a.quando.localeCompare(b.quando)),
  };
  return { pendencia, dePessoa: !!dePessoa };
}

export type PlanoPendencias = {
  gravar: Gravar[];
  /** Chaves antigas cuja pendência passou para a chave de hoje: apagar só depois de gravar. */
  apagar: string[];
  uso: Uso;
  contagem: { novas: number; reabertas: number; resolvidasAuto: number; abertasNaLeva: number; porRegra: number };
};

export function planejarPendencias({ vistas, bateram, existentes, envios, regras, faixa, conciliacaoId, agora }: {
  vistas: ContaVista[];
  bateram: Conta[];
  /** Pendências das contas da rodada, com a chave de hoje ou com outra (pendenciasDasContas). */
  existentes: Pendencia[];
  /** Contas com problema que já estão na Omie (enviosAtivos). */
  envios: Map<string, string>;
  regras: Regra[];
  faixa: { min: number; max: number };
  conciliacaoId: string;
  agora: string;
}): PlanoPendencias {
  const uso: Uso = new Map();
  const gravar: Gravar[] = [];
  const apagar: string[] = [];
  const contagem = { novas: 0, reabertas: 0, resolvidasAuto: 0, abertasNaLeva: 0, porRegra: 0 };
  const nota = (status: string, motivo: string): Entrada => ({ status, quando: agora, por: "sistema", motivo });

  // o mesmo boleto pode vir de dois arquivos (matriz e filial) e o mesmo título de dois relatórios: uma pendência por chave
  const problemas = new Map<string, ContaVista>();
  for (const v of vistas) if (!problemas.has(v.dados.chave)) problemas.set(v.dados.chave, v);
  const batidas = new Map<string, Conta>();
  for (const b of bateram) if (!problemas.has(b.chave)) batidas.set(b.chave, b);

  const porChave = new Map(existentes.map((p) => [p.chave, p]));
  // pendências de boletos da rodada guardadas com outra filial. Boleto igual em duas filiais na mesma rodada continua sendo duas
  // contas, e o que é de filial de outra faixa fica para a conciliação dela
  const soltas = new Map<string, Pendencia[]>();
  for (const p of existentes) {
    if (!ehBoleto(p.chave) || problemas.has(p.chave) || batidas.has(p.chave)) continue;
    if (p.filial != null && (p.filial < faixa.min || p.filial > faixa.max)) continue;
    soltas.set(codigoDaConta(p.chave), [...(soltas.get(codigoDaConta(p.chave)) ?? []), p]);
  }
  const tratadas = new Set<string>();
  /** As pendências da mesma conta que estão no banco com outra chave. Cada uma é usada uma vez só. */
  const comOutraChave = (chave: string, fornecedor: string | null | undefined) => {
    const antiga = porChave.get(chaveSemFornecedor(chave));
    const lista = ehBoleto(chave) ? (soltas.get(codigoDaConta(chave)) ?? []) : antiga && antiga.chave !== chave && mesmoFornecedor(antiga.beneficiario, fornecedor) ? [antiga] : [];
    const livres = lista.filter((p) => !tratadas.has(p.chave));
    for (const p of livres) tratadas.add(p.chave);
    return livres;
  };

  for (const { dados, alvo } of problemas.values()) {
    const outras = comOutraChave(dados.chave, dados.beneficiario);
    const ja = juntar(porChave.get(dados.chave), outras);
    apagar.push(...outras.map((p) => p.chave));
    const via = envios.get(contaDaChave(dados.chave));
    const regra = primeiraRegra(regras, alvo, "pendencia");

    if (!ja) {
      // auto explícito: no upsert em lote, coluna que falta numa linha vai nula, e a nova entra junto com as que já existem
      const nova: Gravar = { ...dados, status: "pendente", auto: false, criado_em: agora, historico: [nota("pendente", "Encontrada na conciliação")] };
      if (via) {
        contagem.resolvidasAuto += 1;
        gravar.push(fecharPorEnvio(nova, motivoDoEnvio(via), agora));
        continue;
      }
      contagem.novas += 1;
      if (regra) {
        contagem.porRegra += 1;
        contarUso(uso, regra);
      }
      gravar.push(regra ? aplicarDecisao(nova, { status: regra.pendencia_acao as StatusRegra, regra, motivo: motivoDaRegra(regra) }, agora) : nova);
      continue;
    }

    const ex = ja.pendencia;
    const historico = [...historicoDe(ex)];
    const filialAntiga = outras.find((p) => p.filial !== dados.filial);
    if (ehBoleto(dados.chave) && filialAntiga) historico.push(nota(ex.status, `O boleto passou da filial ${filialAntiga.filial ?? "não informada"} para a ${dados.filial ?? "não informada"}`));
    let linha: Gravar = { ...ex, ...dados, historico };
    // decisão de alguém (resolvido/justificado à mão) continua valendo; só os dados vistos são atualizados
    if (ex.status === "resolvido" && ex.auto && !ex.regra_id) {
      if (!via) {
        historico.push(nota("pendente", "Voltou a aparecer na conciliação"));
        linha = { ...linha, status: "pendente", auto: false, motivo: null, decidido_por: null, decidido_em: null };
        contagem.reabertas += 1;
      } else if (!MOTIVOS_DE_ENVIO.includes(ex.motivo ?? "")) linha = fecharPorEnvio(linha, motivoDoEnvio(via), agora);
    } else if (via && ex.status === "pendente" && !ja.dePessoa) {
      // aberta pelo sistema com a conta já na Omie: até 22/12/2026 toda conciliação reabria o que tinha sido enviado
      linha = fecharPorEnvio(linha, motivoDoEnvio(via), agora);
      contagem.resolvidasAuto += 1;
    }
    // regra só trata a que está pendente ou a que ela mesma tratou (e reabre se não vale mais)
    const decisao = decidirPendencia({ status: linha.status!, auto: !!linha.auto, regra_id: linha.regra_id ?? null }, regra);
    if (decisao?.regra) {
      linha = aplicarDecisao(linha, decisao, agora);
      contagem.porRegra += 1;
      contarUso(uso, decisao.regra);
    } else if (decisao && via) linha = fecharPorEnvio(linha, motivoDoEnvio(via), agora);
    else if (decisao) {
      linha = aplicarDecisao(linha, decisao, agora);
      contagem.reabertas += 1;
    }
    gravar.push(linha);
  }
  contagem.abertasNaLeva = problemas.size;

  for (const b of batidas.values()) {
    const daChave = porChave.get(b.chave);
    for (const ex of [...(daChave ? [daChave] : []), ...comOutraChave(b.chave, b.fornecedor)]) {
      if (!pendenciaAberta(ex.status)) continue;
      const motivo = "Conciliou automaticamente";
      gravar.push({ ...ex, status: "resolvido", auto: true, motivo, decidido_por: null, decidido_em: agora, regra_id: null, historico: [...historicoDe(ex), nota("resolvido", motivo)], visto_em: agora, conciliacao_id: conciliacaoId });
      contagem.resolvidasAuto += 1;
    }
  }
  return { gravar, apagar, uso, contagem };
}
