import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha } from "../apoio/supabase-falso";

// A sessão é a de verdade (perfil lido do banco falso): é ela que junta o papel com o módulo bloqueado.
const { t, chamou } = vi.hoisted(() => {
  const t = { banco: null as unknown, robos: [] as string[] };
  return { t, chamou: (nome: string, resposta: unknown) => async () => (t.robos.push(nome), resposta) };
});
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${decodeURIComponent(para.replaceAll("+", " "))}`);
  },
}));
vi.mock("@/lib/integracoes/segredos", async (original) => {
  const login = async () => ({ usuario: "robo", senha: "segredo", url: "https://trier.teste", origem: "sistema" });
  return { ...(await original<object>()), chaveBunker: async () => "chave", chaveGoogleMapsServico: async () => "chave", credenciaisClickServico: login, credenciaisTrier: login };
});
vi.mock("@/lib/click/coleta", () => ({ MESES_CLICK: 14, coletarClick: chamou("click", { ok: true, mensagem: "Certo.", erros: [], meses: 1, dias: 1, linhas: 1, estoque: 1 }) }));
vi.mock("@/lib/click/produtos", () => ({ coletarProdutosClick: chamou("click-produtos", { ok: true, mensagem: "Certo.", erros: [], lojas: 1, faltam: 0, produtos: 1 }) }));
vi.mock("@/lib/crm/bunker-api", async (original) => ({ ...(await original<object>()), importarDiaBunker: chamou("bunker", { ok: true, mensagem: "Certo." }) }));
vi.mock("@/lib/vendas/coleta", async (original) => ({ ...(await original<object>()), coletarVendas: chamou("trier", { ok: 1, vazios: 0, erros: [], restantes: [], ms: 1000 }) }));
vi.mock("@/lib/vendas/leitura", async (original) => ({ ...(await original<object>()), relerColetas: chamou("reler", { total: 1, lidas: 1, erros: [], restantes: 0 }) }));
vi.mock("@/lib/micromarketing/google", async (original) => ({
  ...(await original<object>()),
  buscarEmpresasPerto: async () => ({ lugares: [{ id: "g1", nome: "Empresa do Google", endereco: "", lat: -28, lng: -49, segmento: "", telefone: "", site: "", distanciaM: 10 }], consultas: 1, erros: [] }),
}));

import * as mkt from "@/app/(app)/micromarketing/actions";
import * as crm from "@/app/(app)/vendas/crm/actions";
import * as click from "@/app/(app)/vendas/indicadores/actions";
import * as metas from "@/app/(app)/vendas/metas/actions";
import * as robo from "@/app/(app)/vendas/robo/actions";
import * as tele from "@/app/(app)/vendas/televendas/actions";
import * as vendedores from "@/app/(app)/vendas/vendedores/actions";
import { SEM_PERMISSAO } from "@/lib/auth/session";
import { PAPEIS, papelEfetivo, type AppRole } from "@/lib/roles";
import { diasAtras, hojeBrasil } from "@/lib/validacao/datas";

const EU = "00000000-0000-4000-8000-000000000001";
const LOJA = "00000000-0000-4000-8000-0000000000a1";
const EMPRESA = "00000000-0000-4000-8000-0000000000e1";
const EMPRESA_SEM_VISITA = "00000000-0000-4000-8000-0000000000e2";
const VISITA = "00000000-0000-4000-8000-0000000000f1";
const PESSOA = "00000000-0000-4000-8000-0000000000c1";

const formulario = (campos: Record<string, string | Blob>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  return fd;
};
const mes = `${hojeBrasil().slice(0, 7)}-01`;
const ontem = diasAtras(1);
const csv = new File(["COD_UNIVEND;NOM_FANTASI;COD_VENDEDOR;QTD_TOTVENDAS;QTD_TOTFIDELIZ;VAL_TOTVENDA;VAL_TOTFIDELIZ\n1;FCT F001;7;10;5;100,00;50,00\n"], "crm.csv", { type: "text/csv" });

const COMERCIAL = "Comercial";
const ACOES: [string, string, AppRole[], () => Promise<unknown>][] = [
  ["micromarketing: marcar a loja", COMERCIAL, ["admin", "marketing", "coordenador", "gerente"], () => mkt.salvarLocalLoja({}, formulario({ branch_id: LOJA, modo: "gps", lat: "-28.1", lng: "-49.1" }))],
  ["micromarketing: buscar no Google", COMERCIAL, ["admin", "marketing", "coordenador", "gerente"], () => mkt.buscarEmpresasGoogle({}, formulario({ branch_id: LOJA, termos: "empresa" }))],
  ["micromarketing: salvar empresa", COMERCIAL, ["admin", "marketing", "coordenador", "gerente"], () => mkt.salvarEmpresa({}, formulario({ branch_id: LOJA, nome: "Empresa nova" }))],
  ["micromarketing: lançar visita", COMERCIAL, ["admin", "marketing", "coordenador", "gerente"], () => mkt.registrarVisita({}, formulario({ empresa_id: EMPRESA, resultado: "apresentou" }))],
  ["micromarketing: apagar visita", COMERCIAL, ["admin", "marketing", "coordenador", "gerente"], () => mkt.apagarVisita(formulario({ id: VISITA }))],
  ["micromarketing: apagar empresa", COMERCIAL, ["admin", "marketing", "coordenador", "gerente"], () => mkt.apagarEmpresa(formulario({ id: EMPRESA_SEM_VISITA }))],
  ["micromarketing: meta da loja", COMERCIAL, ["admin", "marketing", "coordenador"], () => mkt.salvarMeta({}, formulario({ branch_id: LOJA, mes, visitas: "10", convenios: "1" }))],
  ["CRM: enviar o arquivo", COMERCIAL, ["admin", "financeiro"], () => crm.importarCrm({}, formulario({ arquivo: csv, dia: ontem }))],
  ["CRM: buscar no Bunker", COMERCIAL, ["admin", "financeiro"], () => crm.buscarCrmBunker({}, formulario({ de: ontem, ate: ontem }))],
  ["indicadores: buscar do Click", COMERCIAL, ["admin"], () => click.buscarClickAgora({}, new FormData())],
  ["indicadores: buscar os produtos", COMERCIAL, ["admin"], () => click.buscarProdutosClickAgora({}, new FormData())],
  ["metas: salvar", COMERCIAL, ["admin", "financeiro"], () => metas.salvarMetas({}, formulario({ mes, "m|televendas": "1.000,00" }))],
  ["metas: preencher", COMERCIAL, ["admin", "financeiro"], () => metas.preencherMetas({}, formulario({ mes, secao: "filiais" }))],
  ["metas dos indicadores: salvar", COMERCIAL, ["admin", "financeiro"], () => metas.salvarMetasIndicadores({}, formulario({ mes, "i|rede|crm": "55" }))],
  ["metas dos indicadores: preencher", COMERCIAL, ["admin", "financeiro"], () => metas.preencherMetasIndicadores({}, formulario({ mes }))],
  ["robô de vendas: buscar", "Automações", ["admin"], () => robo.buscarVendasAgora({}, formulario({ de: ontem, ate: ontem, relatorio: "filiais" }))],
  ["robô de vendas: ler de novo", "Automações", ["admin"], () => robo.relerVendas({}, new FormData())],
  ["televendas: incluir na equipe", COMERCIAL, ["admin"], () => tele.salvarVendedorTele({}, formulario({ vendedor_codigo: "77", nome: "Pessoa", equipe: "Central" }))],
  ["televendas: tirar da equipe", COMERCIAL, ["admin"], () => tele.tirarVendedorTele(formulario({ vendedor_codigo: "55" }))],
  ["televendas: responsável", COMERCIAL, ["admin"], () => tele.salvarResponsavelTele({}, formulario({ responsavel: PESSOA }))],
  ["vendedores: ligar", COMERCIAL, ["admin"], () => vendedores.ligarVendedor(formulario({ codigo: "77", nome: "VENDEDOR", employee: PESSOA }))],
  ["vendedores: ligar as sugestões", COMERCIAL, ["admin"], () => vendedores.ligarSugestoes(formulario({ pares: JSON.stringify([{ c: 77, e: PESSOA, n: "VENDEDOR" }]) }))],
  ["vendedores: desligar", COMERCIAL, ["admin"], () => vendedores.desligarVendedor(formulario({ codigo: "66" }))],
];

const venda = { branch_id: LOJA, codigo: "F001", nome: "Loja", regional: "Sul", venda: 1000, atendimentos: 10, itens: 10, unidades: 20, venda_grupos: 1000, custo: 500, premium: 100, generico: 0, similares: 0, referencia: 0, fortvigor: 0, dias: 1 };
let gravou: () => string[];
/** Roda a ação como a pessoa e diz o que ela conseguiu fazer (gravar, chamar função que grava ou mandar o robô buscar). */
async function rodar(papel: AppRole, bloqueios: string[], acao: () => Promise<unknown>) {
  const funcoes: string[] = [];
  const perfil = { id: EU, nome: "Pessoa de teste", papel, branch_id: LOJA, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: "Sul", admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: bloqueios };
  const empresa = { branch_id: LOJA, nome: "Empresa", etapa: "prospectar", lat: -28, lng: -49, contato_nome: "", contato_telefone: "" };
  const falso = supabaseFalso({
    tabelas: {
      profiles: [perfil],
      mkt_lojas: [{ branch_id: LOJA, lat: -28, lng: -49, raio_m: 1000 }],
      mkt_empresas: [{ ...empresa, id: EMPRESA }, { ...empresa, id: EMPRESA_SEM_VISITA, nome: "Outra" }],
      mkt_visitas: [{ id: VISITA, empresa_id: EMPRESA, branch_id: LOJA, data: "2026-11-10", resultado: "retornar", foto_path: null }],
      vendas_televendas_vendedores: [{ vendedor_codigo: 55, nome: "Pessoa", equipe: "Central" }],
      vendas_vendedor_vinculo: [{ vendedor_codigo: 66, vendedor_nome: "VENDEDOR", employee_id: PESSOA, profile_id: null }],
    },
    rpc: {
      mkt_lojas_permitidas: () => [{ id: LOJA, codigo: "F001", nome: "Loja" }],
      vendas_filiais: () => [venda],
      crm_importar: () => (funcoes.push("crm_importar"), "id"),
      televendas_definir_responsavel: () => (funcoes.push("televendas_definir_responsavel"), 0),
    } satisfies Record<string, (args: Linha) => unknown>,
  });
  t.banco = { ...falso, auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => {} } };
  t.robos = [];
  gravou = () => [...falso.gravacoes.filter((g) => g.tabela !== "audit_logs").map((g) => g.tabela), ...funcoes, ...t.robos];
  return await acao().catch((e: Error) => e.message);
}

describe("quem pode agir nas telas do Comercial", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

  it.each(ACOES)("%s: só os papéis de sempre", async (_, _grupo, papeis, acao) => {
    for (const papel of PAPEIS) {
      const r = await rodar(papel, [], acao);
      if (papeis.includes(papelEfetivo(papel))) expect(gravou(), `${papel} pode, e voltou ${JSON.stringify(r)}`).not.toEqual([]);
      else expect(gravou(), `${papel} não pode`).toEqual([]);
    }
  });

  it.each(ACOES)("%s: o módulo bloqueado fecha a ação, até para o administrador, e a pessoa fica sabendo", async (_, grupo, papeis, acao) => {
    for (const papel of papeis) {
      const r = await rodar(papel, [grupo], acao);
      expect(gravou(), papel).toEqual([]);
      expect(JSON.stringify(r)).toContain(SEM_PERMISSAO);
    }
  });
});
