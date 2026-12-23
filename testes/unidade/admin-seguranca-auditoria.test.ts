// A trilha de auditoria pelo lado do portal: quem grava, o que acontece quando o registro falha e o que a tela lê.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Linha, Opcoes } from "../apoio/supabase-falso";
import { entrar, EU, formulario, irPara, NOVA, perfil, PESSOA } from "./admin-seguranca-apoio";

const t = vi.hoisted(() => ({ pessoa: null as unknown, servico: null as unknown, cookie: "", emails: 0, saiu: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.pessoa }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.servico }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => irPara);
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "teste.local" }),
  cookies: async () => ({ get: () => (t.cookie ? { value: t.cookie } : undefined), set: (_: string, v: string) => void (t.cookie = v), delete: () => {} }),
}));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: () => {} }));
vi.mock("@/lib/integracoes/segredos", async (original) => ({ ...(await original<object>()), salvarSegredo: async () => {} }));
vi.mock("@/lib/auth/acesso-link", async (original) => ({
  ...(await original<object>()),
  smtpPronto: async () => true,
  enviarLinksAcesso: async (_: unknown, pessoas: { id: string }[]) => ({ enviados: t.saiu ? pessoas.map((p) => p.id) : [], falhas: t.saiu ? [] : ["recusou"], parou: null, semSmtp: false }),
}));

import { responderPedido } from "@/app/(app)/configuracoes/acessos/actions";
import { salvarSmtp } from "@/app/(app)/configuracoes/integracoes/actions";
import { mudarRecurso } from "@/app/(app)/configuracoes/recursos/actions";
import { convidarUsuario, enviarRedefinicaoSenha, excluirUsuario, salvarUsuario } from "@/app/(app)/configuracoes/usuarios/actions";
import { abrirAcesso } from "@/app/auth/acesso/actions";
import { updatePassword } from "@/app/login/actions";
import { FORA_DA_AUDITORIA, registrarAuditoria } from "@/lib/auditoria";
import { lerFiltrosAuditoria, listarAuditoria, listarAutoresAuditoria } from "@/lib/data/auditoria";

const PEDIDO = "00000000-0000-4000-8000-0000000000c1";
const semTrilha: Opcoes["falhar"] = (c) => (c.tabela === "audit_logs" && c.operacao === "inserir" ? "permission denied" : undefined);
const responder = (acao: Promise<unknown>) => acao.catch((e: Error) => e.message);
let banco: ReturnType<typeof entrar>;
let excluidas: string[];
function preparar(o: Parameters<typeof entrar>[0] = {}) {
  excluidas = [];
  banco = entrar({
    ...o,
    tabelas: {
      acesso_solicitacoes: [{ id: PEDIDO, solicitante: PESSOA, solicitante_nome: "Pessoa", status: "pendente", tela: "DRE", rota: "/financeiro/dre", perfil: null }],
      ...o.tabelas,
      profiles: [perfil({ id: PESSOA, nome: "Pessoa" }), ...(o.tabelas?.profiles ?? [])],
    },
    auth: {
      updateUser: async () => ({ error: null }),
      verifyOtp: async () => ({ data: { user: { id: PESSOA } }, error: null }),
      admin: {
        createUser: async () => (banco.tabelas.profiles.push(perfil({ id: NOVA, nome: "nova", ativo: false })), { data: { user: { id: NOVA } }, error: null }),
        deleteUser: async (id: string) => (excluidas.push(id), { error: null }),
        getUserById: async () => ({ data: { user: { email: "pessoa@teste.local" } } }),
        generateLink: async () => ({ data: { properties: { hashed_token: "x" } }, error: null }),
      },
    },
  });
  t.pessoa = t.servico = banco;
  return banco;
}

beforeEach(() => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "chave-de-teste");
  Object.assign(t, { cookie: "", saiu: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("quem grava a trilha", () => {
  const registro = { userId: EU, acao: "editar", entidade: "branches" } as const;
  it("é o servidor do portal, e não o login da pessoa", async () => {
    const [pessoa, servico] = [entrar(), entrar()];
    t.servico = servico;
    expect(await registrarAuditoria(pessoa as never, registro)).toBe(true);
    expect([pessoa.registros(), servico.registros()]).toMatchObject([[], [{ user_id: EU, acao: "editar", entidade: "branches" }]]);
  });
  it("sem a chave de serviço (desenvolvimento), usa o login da pessoa", async () => {
    const pessoa = entrar();
    t.servico = null;
    expect(await registrarAuditoria(pessoa as never, registro)).toBe(true);
    expect(pessoa.registros()).toHaveLength(1);
  });
});

describe("ações que não deixavam registro", () => {
  it("mandar o link de nova senha para alguém", async () => {
    preparar();
    expect(await responder(enviarRedefinicaoSenha(formulario({ email: `${PESSOA}@teste.local` })))).toContain("REDIRECT");
    expect(banco.registros()).toMatchObject([{ user_id: EU, acao: "senha", entidade: "profiles", registro_id: PESSOA }]);
  });
  it("e, se o e-mail não saiu, a trilha não diz que saiu", async () => {
    t.saiu = false;
    preparar();
    await responder(enviarRedefinicaoSenha(formulario({ email: `${PESSOA}@teste.local` })));
    expect(banco.registros()).toEqual([]);
  });
  it("abrir o link do e-mail e, depois, criar a senha", async () => {
    const token = "a".repeat(43);
    preparar({ tabelas: { acesso_links: [{ id: "l1", profile_id: PESSOA, motivo: "convite", usado_em: null }] } });
    banco.tabelas.acesso_links[0].token_hash = (await import("node:crypto")).createHash("sha256").update(token).digest("hex");
    expect(await responder(abrirAcesso(formulario({ token })))).toBe("REDIRECT /auth/atualizar-senha");
    banco.auth.getClaims = async () => ({ data: { claims: { sub: PESSOA, email: "pessoa@teste.local" } } });
    expect(await responder(updatePassword({}, formulario({ senha: "senha de teste", senha2: "senha de teste" })))).toBe("REDIRECT /portal");
    expect(banco.registros()).toMatchObject(Array(2).fill({ user_id: PESSOA, acao: "senha", entidade: "profiles", registro_id: PESSOA }));
    expect(JSON.stringify(banco.registros())).not.toContain("senha de teste");
  });
});

describe("quando o registro falha, quem fez fica sabendo", () => {
  it.each<[string, () => Promise<unknown>]>([
    ["alterar um usuário", () => salvarUsuario(PESSOA, {}, formulario({ nome: "Outro nome", papel: "usuario", ativo: "on" }))],
    ["convidar", () => convidarUsuario({}, formulario({ nome: "Nova", email: "nova@teste.local", papel: "usuario" }))],
  ])("%s: vale, e a lista avisa", async (_, acao) => {
    preparar({ falhar: semTrilha });
    expect(await responder(acao())).toMatch(/^REDIRECT .*&sem_registro=1$/);
    preparar();
    expect(await responder(acao())).not.toContain("sem_registro");
  });
  it.each<[string, () => Promise<unknown>, string]>([
    ["responder pedido de acesso", () => responderPedido({}, formulario({ id: PEDIDO, decisao: "atendida" })), "acesso_solicitacoes"],
    ["ligar um recurso", () => mudarRecurso(formulario({ recurso: "ponto_aprovar_leitor", situacao: "ligado", visto: "desligado" })), "sistema_config"],
    ["trocar uma credencial", () => salvarSmtp({}, formulario({ porta: "465" })), ""],
  ])("%s: vale, e a resposta avisa", async (_, acao, tabela) => {
    preparar({ falhar: semTrilha });
    expect(JSON.stringify(await acao())).toContain(FORA_DA_AUDITORIA);
    expect(banco.gravou()).toEqual(tabela ? [tabela] : []);
    preparar();
    expect(JSON.stringify((await acao()) ?? {})).not.toContain(FORA_DA_AUDITORIA);
  });
  it("excluir um usuário não acontece sem o registro", async () => {
    preparar({ falhar: semTrilha });
    const excluir = () => responder(excluirUsuario(PESSOA, {}, formulario({ confirmacao: `${PESSOA}@teste.local` })));
    expect(await excluir()).toEqual({ erro: expect.stringContaining("auditoria") });
    expect(excluidas).toEqual([]);
    preparar();
    expect(await excluir()).toBe("REDIRECT /configuracoes/usuarios?excluido=1");
    expect(excluidas).toEqual([PESSOA]);
  });
});

describe("leitura da trilha", () => {
  const SAIU = "00000000-0000-4000-8000-0000000000e1";
  const linha = (id: string, l: Linha = {}): Linha => ({
    id, acao: "editar", entidade: "branches", registro_id: null, valor_anterior: null, valor_novo: null, created_at: `2026-12-0${id}T12:00:00Z`, user_id: EU, usuario: { nome: "Administrador de teste" },
    origem: null, autor_id: EU, autor_nome: "Administrador de teste", ...l,
  });
  const trilha = () => [
    linha("1"),
    linha("2", { user_id: null, usuario: null, autor_id: SAIU, autor_nome: "Pessoa que saiu" }),
    linha("3", { acao: "excluir", entidade: "profiles", registro_id: SAIU, valor_anterior: { nome: "Pessoa que saiu" } }),
    linha("4", { entidade: "profiles", origem: "banco" }),
  ];
  const ids = async (sp: Record<string, string>) => (await listarAuditoria(lerFiltrosAuditoria(sp))).itens.map((r) => r.id);

  it("traz o registro das telas; o automático do banco vem quando a pessoa pede", async () => {
    preparar({ tabelas: { audit_logs: trilha() } });
    expect([await ids({}), await ids({ origem: "banco" })]).toEqual([["3", "2", "1"], ["4"]]);
  });
  it("o filtro acha o que foi feito por quem já foi excluído, e a pessoa continua na lista", async () => {
    preparar({ tabelas: { audit_logs: trilha() } });
    expect(await ids({ usuario: SAIU })).toEqual(["2"]);
    expect(await listarAutoresAuditoria()).toContainEqual({ id: SAIU, nome: "Pessoa que saiu", excluido: true });
  });
  it("sem a migração 0373, mostra a trilha como antes", async () => {
    preparar({ tabelas: { audit_logs: trilha().slice(0, 3) }, semColunas: ["autor_nome"] });
    const r = await listarAuditoria(lerFiltrosAuditoria({ origem: "banco", usuario: EU }));
    expect([r.completa, r.itens.map((l) => l.id)]).toEqual([false, ["3", "1"]]);
  });
  it("página que não existe mais mostra a última", async () => {
    preparar({ tabelas: { audit_logs: Array.from({ length: 60 }, (_, i) => linha(String(i), { created_at: "2026-12-01T12:00:00Z" })) } });
    const r = await listarAuditoria(lerFiltrosAuditoria({ pagina: "999" }));
    expect([r.pagina, r.itens.length, r.total]).toEqual([2, 10, 60]);
  });
  it("palavra interna do JavaScript no endereço não vira filtro", () => {
    for (const p of ["toString", "constructor", "__proto__"]) expect(lerFiltrosAuditoria({ entidade: p, acao: p, origem: p })).toEqual(lerFiltrosAuditoria({}));
  });
  it("a lista de pessoas do filtro não para nas primeiras mil", async () => {
    preparar({ tabelas: { profiles: Array.from({ length: 1200 }, (_, i) => perfil({ id: `p${i}`, nome: `Pessoa ${String(i).padStart(4, "0")}` })) } });
    expect(await listarAutoresAuditoria()).toHaveLength(1202);
  });
});
