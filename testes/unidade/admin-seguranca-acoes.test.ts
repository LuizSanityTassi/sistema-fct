import { beforeEach, describe, expect, it, vi } from "vitest";
import { entrar, EU, formulario, irPara, PESSOA, perfil } from "./admin-seguranca-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown, fora: [] as string[] }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => irPara);
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "teste.local" }), cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: () => {} }));
// o cofre de senhas e os sistemas de fora ficam de fora do teste: aqui só importa se a ação chegou até eles
vi.mock("@/lib/integracoes/segredos", async (original) => ({
  ...(await original<object>()),
  salvarSegredo: async (_: unknown, nome: string) => void t.fora.push(nome),
  credenciaisTrier: async () => (t.fora.push("trier"), {}),
}));
vi.mock("@/lib/auth/acesso-link", async (original) => ({
  ...(await original<object>()),
  smtpPronto: async () => true,
  perfilPorEmail: async () => ({ id: PESSOA, nome: "Pessoa", email: "pessoa@teste.local" }),
  enviarLinksAcesso: async (_: unknown, pessoas: { id: string }[]) => (t.fora.push("e-mail"), { enviados: pessoas.map((p) => p.id), falhas: [], parou: null, semSmtp: false }),
}));

import * as acessos from "@/app/(app)/configuracoes/acessos/actions";
import * as integracoes from "@/app/(app)/configuracoes/integracoes/actions";
import * as recursos from "@/app/(app)/configuracoes/recursos/actions";
import * as usuarios from "@/app/(app)/configuracoes/usuarios/actions";
import { SEM_PERMISSAO } from "@/lib/auth/session";
import { PAPEIS, papelEfetivo, type AppRole } from "@/lib/roles";

const PEDIDO = "00000000-0000-4000-8000-0000000000c1";
const ACOES: [string, () => Promise<unknown>][] = [
  ["responder pedido de acesso", () => acessos.responderPedido({}, formulario({ id: PEDIDO, decisao: "atendida" }))],
  ["ligar um recurso", () => recursos.mudarRecurso(formulario({ recurso: "ponto_aprovar_leitor", situacao: "ligado", visto: "desligado" }))],
  ["integração do Trier", () => integracoes.salvarTrier({}, formulario({ usuario: "robo" }))],
  ["integração da Omie", () => integracoes.salvarOmie({}, formulario({ empresa: "varela", app_key: "1" }))],
  ["e-mail do sistema", () => integracoes.salvarSmtp({}, formulario({ porta: "465" }))],
  ["integração do Bunker", () => integracoes.salvarBunker({}, formulario({ chave: "1" }))],
  ["integração do Click", () => integracoes.salvarClick({}, formulario({ senha: "1" }))],
  ["integração do Google", () => integracoes.salvarGoogleMaps({}, formulario({ chave: "1" }))],
  ["diagnóstico dos relatórios de caixa", () => integracoes.diagnosticarRelatoriosTrier({}, formulario({ dia: "2026-12-01" }))],
  ["diagnóstico dos relatórios de vendas", () => integracoes.diagnosticarRelatoriosVendasTrier({}, formulario({ dia: "2026-12-01" }))],
  ["convidar usuário", () => usuarios.convidarUsuario({}, formulario({ nome: "Nova", email: "nova@teste.local", papel: "usuario" }))],
  ["alterar usuário", () => usuarios.salvarUsuario(PESSOA, {}, formulario({ nome: "Outro nome", papel: "usuario", ativo: "on" }))],
  ["enviar convites", () => usuarios.enviarConvites({}, formulario({ id: PESSOA }))],
  ["redefinir senha", async () => usuarios.enviarRedefinicaoSenha(formulario({ email: "pessoa@teste.local" }))],
  ["excluir usuário", () => usuarios.excluirUsuario(PESSOA, {}, formulario({ confirmacao: `${PESSOA}@teste.local` }))],
];

let banco: ReturnType<typeof entrar>;
/** Roda a ação como a pessoa. `mexeu` = o que ela conseguiu gravar, apagar ou mandar para fora. */
async function rodar(papel: AppRole, bloqueios: string[], acao: () => Promise<unknown>) {
  t.fora = [];
  t.banco = banco = entrar({
    papel,
    bloqueios,
    tabelas: {
      profiles: [perfil({ id: PESSOA, nome: "Pessoa" })],
      acesso_solicitacoes: [{ id: PEDIDO, solicitante: PESSOA, solicitante_nome: "Pessoa", status: "pendente", tela: "DRE", rota: "/financeiro/dre", perfil: null }],
    },
    rpc: { usuarios_acesso: () => [{ id: PESSOA, confirmado: false, convidado_em: null, ultimo_login: null }] },
    auth: {
      admin: {
        createUser: async () => (t.fora.push("conta nova"), { data: { user: { id: PESSOA } }, error: null }),
        deleteUser: async () => (t.fora.push("conta excluída"), { error: null }),
      },
    },
  });
  const resposta = await acao().catch((e: Error) => {
    if (!e.message.startsWith("REDIRECT")) throw e;
    return undefined;
  });
  return { resposta, mexeu: [...banco.gravou(), ...t.fora], registros: banco.registros() };
}

describe("ações de Administração", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

  it.each(ACOES)("%s: só quem vale como administrador faz", async (_, acao) => {
    const fez: AppRole[] = [];
    for (const papel of PAPEIS) if ((await rodar(papel, [], acao)).mexeu.length) fez.push(papel);
    expect(fez).toEqual(PAPEIS.filter((p) => papelEfetivo(p) === "admin"));
  });

  it.each(ACOES)("%s: administrador com o módulo bloqueado não faz, e a resposta diz por quê", async (_, acao) => {
    const r = await rodar("admin", ["Administração"], acao);
    expect([r.resposta, r.mexeu, r.registros]).toEqual([{ erro: SEM_PERMISSAO }, [], []]);
  });

  it("bloqueio de outro módulo não atrapalha", async () => {
    expect((await rodar("admin", ["Financeiro"], () => recursos.mudarRecurso(formulario({ recurso: "ponto_aprovar_leitor", situacao: "ligado", visto: "desligado" })))).mexeu).toEqual(["sistema_config"]);
    expect(banco.registros()).toMatchObject([{ user_id: EU, entidade: "sistema_config" }]);
  });
});
