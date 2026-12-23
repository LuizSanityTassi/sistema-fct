import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Linha, Opcoes } from "../apoio/supabase-falso";
import { entrar, formulario, irPara, LOJA, NOVA, perfil } from "./admin-seguranca-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown, chaveNoServidor: true, caixaDoSistema: true, contas: [] as string[], cadastrosAbertos: 0 }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => (t.chaveNoServidor ? t.banco : null) }));
vi.mock("@supabase/supabase-js", async (original) => ({ ...(await original<object>()), createClient: () => ({ auth: { signUp: async () => (t.cadastrosAbertos++, { data: { user: { id: NOVA } }, error: null }) } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => irPara);
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "teste.local" }) }));
vi.mock("@/lib/auth/acesso-link", () => ({
  smtpPronto: async () => t.caixaDoSistema,
  perfilPorEmail: async () => null,
  enviarLinksAcesso: async (_: unknown, pessoas: { id: string }[]) => ({ enviados: pessoas.map((p) => p.id), falhas: [], parou: null, semSmtp: false }),
}));

import { convidarUsuario } from "@/app/(app)/configuracoes/usuarios/actions";
import { salvarAcessoRelogio } from "@/app/(app)/ponto/relogio/actions";

const CONVITE = { nome: "Pessoa Nova", email: "nova@teste.local", papel: "gerente", branch_id: LOJA };
const FICHA = "00000000-0000-4000-8000-0000000000d1";

/** Banco em que a conta nova nasce desativada, como o gatilho do login faz. */
function preparar(o: Opcoes = {}) {
  const nasce = async ({ email }: { email: string }) => {
    t.contas.push(email);
    banco.tabelas.profiles.push(perfil({ id: NOVA, email, nome: "nova", ativo: false }));
    return { data: { user: { id: NOVA } }, error: null };
  };
  const banco = entrar({
    ...o,
    tabelas: { branches: [{ id: LOJA, codigo: "F01", nome: "Loja", regional: null }], ...o.tabelas },
    auth: { admin: { createUser: nasce, inviteUserByEmail: (email: string) => nasce({ email }), deleteUser: async () => ({ error: null }) } },
  });
  t.banco = banco;
  return banco;
}
const convidar = (campos: Record<string, string> = {}) => convidarUsuario({}, formulario({ ...CONVITE, ...campos })).catch((e: Error) => ({ foi: e.message }));

beforeEach(() => {
  Object.assign(t, { chaveNoServidor: true, caixaDoSistema: true, contas: [], cadastrosAbertos: 0 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("convite de usuário", () => {
  it.each([[true], [false]])("a pessoa convidada entra com o acesso ativo (e-mail pela caixa do sistema: %s)", async (caixa) => {
    t.caixaDoSistema = caixa;
    const banco = preparar();
    expect(await convidar()).toEqual({ foi: "REDIRECT /configuracoes/usuarios?convidado=1" });
    expect(banco.linha("profiles", NOVA)).toMatchObject({ ativo: true, papel: "gerente", branch_id: LOJA, nome: "Pessoa Nova" });
  });

  it("também quando a ficha do RH é ligada a outra pessoa no meio do convite", async () => {
    const banco = preparar({
      tabelas: { employees: [{ id: FICHA, nome: "Pessoa da Ficha", status: "ativo" }] },
      unicos: { profiles: [["employee_id"]] },
    });
    const ler = banco.tabelas.profiles;
    const contaCriada = banco.auth as unknown as { admin: { createUser: (c: { email: string }) => Promise<unknown> } };
    const criar = contaCriada.admin.createUser;
    contaCriada.admin.createUser = async (c) => (ler.push(perfil({ id: "outra", employee_id: FICHA })), criar(c));
    expect(await convidar({ employee_id: FICHA })).toMatchObject({ erro: expect.stringContaining("sem o vínculo com a ficha") });
    expect(banco.linha("profiles", NOVA)).toMatchObject({ ativo: true, papel: "gerente", employee_id: null });
  });

  it("sem a chave de serviço no servidor, diz o que falta e não abre cadastro pela chave pública", async () => {
    t.chaveNoServidor = false;
    const banco = preparar();
    expect(await convidar()).toEqual({ erro: expect.stringContaining("SUPABASE_SERVICE_ROLE_KEY") });
    expect([t.cadastrosAbertos, t.contas, banco.gravou()]).toEqual([0, [], []]);
  });

  it("se o perfil não pôde ser ajustado, avisa em vez de dizer que o convite saiu", async () => {
    preparar({ escondida: (c: { tabela: string; operacao: string }, l: Linha) => c.tabela === "profiles" && c.operacao === "alterar" && l.id === NOVA });
    expect(await convidar()).toEqual({ erro: expect.stringContaining("o perfil não pôde ser ajustado") });
  });
});

describe("login do relógio de ponto", () => {
  it("nasce ativo, com o papel de relógio", async () => {
    const banco = preparar();
    expect(await salvarAcessoRelogio({}, formulario({ filial: LOJA, senha: "senha-de-teste", senha2: "senha-de-teste" }))).toMatchObject({ ok: expect.stringContaining("Acesso criado") });
    expect(banco.linha("profiles", NOVA)).toMatchObject({ ativo: true, papel: "relogio", branch_id: LOJA });
  });
});
