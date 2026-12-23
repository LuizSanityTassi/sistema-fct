import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => banco.atual }));
vi.mock("@/lib/auth/session", () => ({ SEM_PERMISSAO: "sem permissão", sessaoPara: async () => ({ id: ADMIN, papel: "admin", bloqueios: [] }) }));
vi.mock("@/lib/auth/acesso-link", () => ({ smtpPronto: async () => false, perfilPorEmail: async () => null, enviarLinksAcesso: async () => ({ enviados: [], falhas: [], parou: null }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "teste.local" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));

import { convidarUsuario, excluirUsuario, salvarUsuario } from "@/app/(app)/configuracoes/usuarios/actions";

const ADMIN = "00000000-0000-4000-8000-000000000001";
const PESSOA = "00000000-0000-4000-8000-000000000002";
const NOVO = "00000000-0000-4000-8000-000000000003";

function preparar(pessoa: Record<string, unknown> = {}, o: Opcoes = {}) {
  const perfil = { nome: "Pessoa", email: "pessoa@teste.local", papel: "usuario", admin_sistema: false, equipe_manutencao: false, branch_id: null, ativo: true, employee_id: null, regional: null, modulos_bloqueados: [], papeis_leitura: [] };
  const tabelas = {
    profiles: [
      { ...perfil, id: ADMIN, nome: "Admin", papel: "admin" },
      { ...perfil, id: PESSOA, ...pessoa },
      { ...perfil, id: NOVO },
    ],
  };
  const convites: string[] = [];
  const falso = supabaseFalso({ tabelas, ...o });
  const auth = { admin: { inviteUserByEmail: async (email: string) => (convites.push(email), { data: { user: { id: NOVO } }, error: null }) } };
  banco.atual = { ...falso, auth };
  const perfilDe = (id: string) => tabelas.profiles.find((p) => p.id === id)!;
  return { gravacoes: falso.gravacoes, convites, perfilDe };
}
const formulario = (campos: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
};

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("dar poderes de administrador", () => {
  it.each([["admin"], ["diretor_geral"]])("editar para %s sem a confirmação não grava nada", async (papel) => {
    const t = preparar();
    const r = await salvarUsuario(PESSOA, {}, formulario({ nome: "Pessoa", papel, ativo: "on" }));
    expect(r.erros?.confirma_admin).toBeTruthy();
    expect(t.gravacoes).toEqual([]);
  });

  it('a marcação "Administrador do sistema" também pede a confirmação', async () => {
    const t = preparar();
    expect((await salvarUsuario(PESSOA, {}, formulario({ nome: "Pessoa", papel: "ti", admin_sistema: "on", ativo: "on" }))).erros?.confirma_admin).toBeTruthy();
    expect(t.gravacoes).toEqual([]);
  });

  it("com a confirmação, grava e registra na auditoria", async () => {
    const t = preparar();
    await expect(salvarUsuario(PESSOA, {}, formulario({ nome: "Pessoa", papel: "diretor_geral", confirma_admin: "on", ativo: "on" }))).rejects.toThrow("REDIRECT /configuracoes/usuarios?salvo=1");
    expect(t.perfilDe(PESSOA)).toMatchObject({ papel: "diretor_geral", admin_sistema: true });
    expect(t.gravacoes.find((g) => g.tabela === "audit_logs")?.valores[0]).toMatchObject({ acao: "editar", valor_novo: { papel: "diretor_geral", admin_sistema: true } });
  });

  it("quem já era administrador não precisa confirmar de novo para trocar o nome", async () => {
    const t = preparar({ papel: "ti", admin_sistema: true });
    await expect(salvarUsuario(PESSOA, {}, formulario({ nome: "Outro nome", papel: "ti", admin_sistema: "on", ativo: "on" }))).rejects.toThrow("REDIRECT");
    expect(t.perfilDe(PESSOA)).toMatchObject({ nome: "Outro nome", admin_sistema: true });
  });

  it("convidar um administrador sem confirmar não cria a conta", async () => {
    const t = preparar();
    const campos = { nome: "Nova Pessoa", email: "nova@teste.local", papel: "admin" };
    expect((await convidarUsuario({}, formulario(campos))).erros?.confirma_admin).toBeTruthy();
    expect(t.convites).toEqual([]);
    await expect(convidarUsuario({}, formulario({ ...campos, confirma_admin: "on" }))).rejects.toThrow("REDIRECT");
    expect(t.convites).toEqual(["nova@teste.local"]);
    expect(t.perfilDe(NOVO).papel).toBe("admin");
  });
});

describe("leitura que falha não vira decisão", () => {
  it("sem conseguir ler o cadastro atual, salvar não altera nada", async () => {
    const t = preparar({}, { falhar: (c) => (c.tabela === "user_branch_access" && c.operacao === "ler" ? "tempo esgotado" : undefined) });
    expect((await salvarUsuario(PESSOA, {}, formulario({ nome: "Pessoa", papel: "gerente", ativo: "on" }))).erro).toContain("nada foi alterado");
    expect(t.gravacoes).toEqual([]);
  });

  it("sem conseguir contar os outros administradores, excluir não segue e diz o motivo", async () => {
    const t = preparar({ papel: "admin" }, { falhar: (c) => (c.contagem ? "tempo esgotado" : undefined) });
    const r = await excluirUsuario(PESSOA, {}, formulario({ confirmacao: "pessoa@teste.local" }));
    expect(r.erro).toContain("Não foi possível conferir se há outro administrador");
    expect(t.gravacoes).toEqual([]);
  });
});
