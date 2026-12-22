import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));
vi.mock("@/lib/integracoes/segredos", async (original) => ({ ...(await original<object>()), chaveGoogleMapsServico: async () => "chave" }));

import { apagarEmpresa, apagarVisita, buscarEmpresasGoogle, registrarVisita, salvarEmpresa, salvarLocalLoja } from "@/app/(app)/micromarketing/actions";
import { campoDaEntrada, escreverReferencia } from "@/lib/arquivos/entrada";
import { empresaComVisitas, empresasDaLoja, localDaLoja, lojasPermitidas, metaDaLoja, ultimasVisitas } from "@/lib/data/micromarketing";
import { ehEtapa, ehResultado } from "@/lib/micromarketing/regras";
import { hojeBrasil } from "@/lib/validacao/datas";

const EU = "00000000-0000-4000-8000-000000000001";
const LOJA = "00000000-0000-4000-8000-0000000000a1";
const EMPRESA = "00000000-0000-4000-8000-0000000000e1";
const VISITA = "00000000-0000-4000-8000-0000000000f1";
const NA_ENTRADA = `pessoa/${EU}/00000000-0000-4000-9000-000000000001`;
const MB = 1024 * 1024;

const formulario = (campos: Record<string, string | Blob>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  return fd;
};
const empresa = (n: number, mais: Linha = {}): Linha => ({ id: `e-${String(n).padStart(5, "0")}`, branch_id: LOJA, nome: `Empresa ${n}`, cnpj: null, etapa: "prospectar", lat: -28, lng: -49, distancia_m: 1, contato_nome: "", contato_telefone: "", segmento: "", endereco: "", ...mais });
const muitas = (n: number) => Array.from({ length: n }, (_, i) => empresa(i + 1));

function entrar(tabelas: Record<string, Linha[]>, o: Omit<Opcoes, "tabelas" | "rpc"> = {}) {
  const perfil = { id: EU, nome: "Pessoa de teste", papel: "marketing", branch_id: null, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: [] };
  const falso = supabaseFalso({ tabelas: { profiles: [perfil], ...tabelas }, rpc: { mkt_lojas_permitidas: () => [{ id: LOJA, codigo: "F001", nome: "Loja" }] }, ...o });
  t.banco = { ...falso, auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => {} } };
  return { ...falso, gravou: () => falso.gravacoes.filter((g) => g.tabela !== "audit_logs") };
}
/** O banco não responde nas consultas (ou gravações) escolhidas. */
const semResposta = (tabela: string, operacao = "ler") => ({ falhar: (c: { tabela: string; operacao: string }) => (c.tabela === tabela && c.operacao === operacao ? "canceling statement due to statement timeout" : undefined) });

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("micromarketing: falha de leitura não vira resposta", () => {
  it("sem conseguir ler as lojas da pessoa, a ação não diz que ela não trabalha ali", async () => {
    const b = entrar({ mkt_lojas: [] }, semResposta("rpc:mkt_lojas_permitidas"));
    const r = await salvarLocalLoja({}, formulario({ branch_id: LOJA, modo: "gps", lat: "-28", lng: "-49" }));
    expect(r.erro).toContain("Não consegui consultar as suas lojas agora");
    expect(b.gravou()).toEqual([]);
    await expect(lojasPermitidas()).rejects.toThrow();
  });

  it("sem conseguir ler o local, não manda marcar a loja de novo", async () => {
    entrar({ mkt_lojas: [{ branch_id: LOJA, lat: -28, lng: -49, raio_m: 1000 }] }, semResposta("mkt_lojas"));
    const r = await buscarEmpresasGoogle({}, formulario({ branch_id: LOJA, termos: "empresa" }));
    expect(r.erro).toContain("Não consegui consultar o local da loja agora");
    await expect(localDaLoja(LOJA)).rejects.toThrow();
  });

  it("sem conseguir ler a meta ou as visitas, a tela não mostra “sem meta” nem “nenhuma visita”", async () => {
    entrar({ mkt_empresas: [empresa(1, { id: EMPRESA })] }, { falhar: (c) => (["mkt_metas", "mkt_visitas"].includes(c.tabela) ? "timeout" : undefined) });
    await expect(metaDaLoja(LOJA, "2026-12-01")).rejects.toThrow();
    await expect(ultimasVisitas(LOJA)).rejects.toThrow();
    await expect(empresaComVisitas(EMPRESA)).rejects.toThrow();
  });

  it.each([
    ["a leitura falha", semResposta("mkt_visitas")],
    ["a contagem volta sem número", { semNumero: (c: { tabela: string }) => c.tabela === "mkt_visitas" }],
  ])("empresa não é apagada quando %s (as visitas sairiam junto)", async (_, o) => {
    const b = entrar({ mkt_empresas: [empresa(1, { id: EMPRESA })], mkt_visitas: [{ id: VISITA, empresa_id: EMPRESA }] }, o);
    const r = await apagarEmpresa(formulario({ id: EMPRESA })).catch((e: Error) => ({ erro: e.message }));
    expect(r?.erro).toContain("Não consegui consultar as visitas dessa empresa agora");
    expect(b.gravou()).toEqual([]);
  });

  it.each<[string, string, () => Promise<{ erro?: string }>]>([
    ["salvar a empresa", "mkt_empresas", () => salvarEmpresa({}, formulario({ branch_id: LOJA, nome: "Nova" }))],
    ["lançar a visita", "mkt_empresas", () => registrarVisita({}, formulario({ empresa_id: EMPRESA, resultado: "apresentou" }))],
    ["lançar a visita (sem saber se já está lançada)", "mkt_visitas", () => registrarVisita({}, formulario({ empresa_id: EMPRESA, resultado: "apresentou" }))],
    ["apagar a visita", "mkt_visitas", () => apagarVisita(formulario({ id: VISITA })) as Promise<{ erro?: string }>],
  ])("%s: sem ler o que precisa, avisa e não grava", async (_, tabela, acao) => {
    const b = entrar({ mkt_empresas: [empresa(1, { id: EMPRESA })], mkt_visitas: [{ id: VISITA, empresa_id: EMPRESA, branch_id: LOJA }] }, semResposta(tabela));
    expect((await acao()).erro).toMatch(/^Não consegui consultar .* agora\. Nada foi gravado/);
    expect(b.gravou()).toEqual([]);
  });
});

describe("micromarketing: loja com mais de 1.000 empresas", () => {
  it("a empresa repetida é achada mesmo no fim da lista", async () => {
    const b = entrar({ mkt_empresas: [...muitas(1500), empresa(1501, { nome: "Padaria São João" })], mkt_lojas: [] });
    const r = await salvarEmpresa({}, formulario({ branch_id: LOJA, nome: "PADARIA SAO JOAO" }));
    expect(r.erro).toContain("Já existe");
    expect(b.gravou()).toEqual([]);
  });

  it("a lista e a última visita vêm inteiras", async () => {
    const visitas = Array.from({ length: 1500 }, (_, i) => ({ id: `v-${i}`, branch_id: LOJA, empresa_id: `e-${String(i + 1).padStart(5, "0")}`, data: "2026-11-10", criado_em: "2026-11-10T12:00:00Z", resultado: "apresentou", proximo_contato: null }));
    entrar({ mkt_empresas: muitas(1500), mkt_visitas: visitas });
    expect(await empresasDaLoja(LOJA, { etapa: null, busca: "" })).toHaveLength(1500);
    expect((await ultimasVisitas(LOJA)).size).toBe(1500);
  });

  it("no mesmo dia, vale a visita lançada por último", async () => {
    const v = (id: string, hora: string, proximo: string | null) => ({ id, branch_id: LOJA, empresa_id: EMPRESA, data: "2026-11-10", criado_em: `2026-11-10T${hora}:00Z`, resultado: "retornar", proximo_contato: proximo });
    entrar({ mkt_visitas: [v("a", "09:00", "2026-11-12"), v("b", "17:00", "2026-11-30")] });
    expect((await ultimasVisitas(LOJA)).get(EMPRESA)?.proximo).toBe("2026-11-30");
  });

  it("marcar a loja refaz a distância de todas", async () => {
    const empresas = muitas(1200);
    entrar({ mkt_empresas: empresas, mkt_lojas: [] });
    const r = await salvarLocalLoja({}, formulario({ branch_id: LOJA, modo: "gps", lat: "-28.01", lng: "-49", raio_m: "1000" }));
    expect(r).toMatchObject({ ok: "Loja marcada no mapa.", avisos: [] });
    expect(empresas.filter((e) => e.distancia_m === 1)).toHaveLength(0);
  });

  it("distância que não foi refeita aparece no aviso", async () => {
    const marcar = () => salvarLocalLoja({}, formulario({ branch_id: LOJA, modo: "gps", lat: "-28.01", lng: "-49", raio_m: "1000" }));
    entrar({ mkt_empresas: muitas(3), mkt_lojas: [] }, { falhar: (c) => (c.tabela === "mkt_empresas" && c.operacao === "alterar" && c.filtros.includes("id.eq.e-00002") ? "timeout" : undefined) });
    expect((await marcar()).avisos).toEqual([expect.stringContaining("1 empresa continua com a distância de antes")]);
    entrar({ mkt_empresas: muitas(3), mkt_lojas: [] }, semResposta("mkt_empresas"));
    expect((await marcar()).avisos).toEqual([expect.stringContaining("continuam as de antes")]);
  });
});

describe("micromarketing: a mensagem diz o que aconteceu", () => {
  it("raio sem a loja marcada não aparece como salvo", async () => {
    entrar({ mkt_lojas: [] });
    const r = await salvarLocalLoja({}, formulario({ branch_id: LOJA, modo: "raio", raio_m: "2000" }));
    expect(r.ok).toBeUndefined();
    expect(r.erro).toContain("Marque a loja no mapa primeiro");
  });

  it("convênio fechado: a visita entra, e se a etapa não mudou a pessoa fica sabendo", async () => {
    const lancar = () => registrarVisita({}, formulario({ empresa_id: EMPRESA, resultado: "fechou" }));
    const b = entrar({ mkt_empresas: [empresa(1, { id: EMPRESA, etapa: "negociando" })], mkt_visitas: [] });
    expect(await lancar()).toEqual({ ok: "Visita lançada. Convênio fechado!", avisos: [] });
    expect(b.gravou().map((g) => g.tabela)).toEqual(["mkt_visitas", "mkt_empresas"]);

    const falhou = entrar({ mkt_empresas: [empresa(1, { id: EMPRESA, etapa: "negociando" })], mkt_visitas: [] }, semResposta("mkt_empresas", "alterar"));
    const r = await lancar();
    expect(r.ok).toBe("Visita lançada.");
    expect(r.avisos).toEqual([expect.stringMatching(/continua em “Negociando”.*“Convênio”/)]);
    expect(falhou.gravou().map((g) => g.tabela)).toEqual(["mkt_visitas"]);
    expect(falhou.gravacoes.find((g) => g.tabela === "audit_logs")?.valores[0]).toMatchObject({ valor_novo: { etapa: "negociando" } });
  });

  it("“constructor” e “toString” não são etapa nem resultado", () => {
    expect([ehEtapa("convenio"), ehEtapa("constructor"), ehResultado("fechou"), ehResultado("toString")]).toEqual([true, false, true, false]);
  });
});

describe("micromarketing: foto da visita", () => {
  const visita = (mais: Record<string, string | Blob> = {}) => formulario({ empresa_id: EMPRESA, resultado: "apresentou", data: hojeBrasil(), ...mais });
  const comFoto = (nome = "fachada.jpg") => visita({ [campoDaEntrada("foto")]: escreverReferencia({ caminho: NA_ENTRADA, nome }) });
  const banco = (tamanho: number, o: Omit<Opcoes, "tabelas" | "rpc"> = {}, tipo = "image/jpeg") =>
    entrar({ mkt_empresas: [empresa(1, { id: EMPRESA })], mkt_visitas: [] }, { arquivos: { [`entrada/${NA_ENTRADA}`]: new Blob([new Uint8Array(tamanho)], { type: tipo }) }, ...o });

  it("de 6 MB, que já chegou pelo envio direto, vai para a visita e sai da área de chegada", async () => {
    const b = banco(6 * MB);
    expect((await registrarVisita({}, comFoto())).ok).toBe("Visita lançada.");
    const guardados = Object.keys(b.arquivos);
    expect(guardados).toHaveLength(1);
    expect(guardados[0]).toMatch(new RegExp(`^micromarketing/${LOJA}/${EMPRESA}/.+\\.jpg$`));
    expect(b.gravou()[0].valores[0].foto_path).toBe(guardados[0].replace("micromarketing/", ""));
  });

  it("acima de 10 MB ou em outro formato é recusada, e continua lá para a pessoa trocar", async () => {
    const b = banco(11 * MB);
    expect((await registrarVisita({}, comFoto())).erros?.foto).toContain("o limite é 10 MB");
    expect(b.gravou()).toEqual([]);
    banco(10, {}, "application/pdf");
    expect((await registrarVisita({}, comFoto("a.pdf"))).erros?.foto).toContain("Formato não aceito");
  });

  it("se a visita não entrou, a foto guardada sai e a que chegou fica para tentar de novo", async () => {
    const b = banco(10, semResposta("mkt_visitas", "inserir"));
    expect((await registrarVisita({}, comFoto())).erro).toContain("Não consegui lançar a visita");
    expect(Object.keys(b.arquivos)).toEqual([`entrada/${NA_ENTRADA}`]);
  });
});
