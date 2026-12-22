// Lista de usuários e o que a tela conta: página que não existe, mais de mil pessoas e texto estranho no endereço.
import { describe, expect, it, vi } from "vitest";
import type { Linha } from "../apoio/supabase-falso";
import { entrar, perfil } from "./admin-seguranca-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
vi.mock("@/lib/auth/acesso-link", () => ({ linkDoToken: async () => ({ ativo: true, usado: false, nome: "Pessoa", email: null, motivo: "convite" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));

import PaginaDoLink from "@/app/auth/acesso/[token]/page";
import PaginaDeLogin from "@/app/login/page";
import { contarPorPapel, convitesPendentes, funcionariosSemLogin, lerFiltrosUsuarios, listarFichasParaVinculo, listarUsuarios } from "@/lib/data/usuarios";

const varios = (n: number, um: (i: number) => Linha) => Array.from({ length: n }, (_, i) => um(i));
const abrir = (tabelas: Record<string, Linha[]>, rpc = {}) => void (t.banco = entrar({ tabelas, rpc }));
const listar = (sp: Record<string, string>) => listarUsuarios(lerFiltrosUsuarios(sp));

describe("lista de usuários", () => {
  it("página que não existe mais mostra a última", async () => {
    abrir({ profiles: varios(59, (i) => perfil({ id: `p${i}`, nome: "Mesmo nome" })) });
    const r = await listar({ pagina: "999" });
    expect([r.pagina, r.paginas, r.total, r.itens.length]).toEqual([3, 3, 60, 10]);
  });
  it("a busca aceita vírgula, parênteses e aspas sem quebrar o filtro", async () => {
    abrir({ profiles: [perfil({ id: "p1", nome: "Maria Teste Silva" })] });
    expect((await listar({ q: 'Maria, (Teste) "Silva"' })).itens.map((u) => u.id)).toEqual(["p1"]);
  });
});

describe("com mais de mil pessoas, ninguém some", () => {
  const PESSOAS = 1200;
  it("nos cartões por papel", async () => {
    abrir({ profiles: varios(PESSOAS, (i) => perfil({ id: `p${i}`, papel: "gerente" })) });
    expect(await contarPorPapel()).toEqual({ admin: 1, gerente: PESSOAS });
  });
  it("nos convites pendentes", async () => {
    abrir({ profiles: varios(PESSOAS, (i) => perfil({ id: `p${i}` })) }, { usuarios_acesso: () => varios(PESSOAS, (i) => ({ id: `p${i}`, confirmado: false, convidado_em: null, ultimo_login: null })) });
    expect(await convitesPendentes()).toHaveLength(PESSOAS);
  });
  it("nas fichas do RH: a que já tem login não volta a aparecer como livre", async () => {
    abrir({
      employees: varios(PESSOAS + 1, (i) => ({ id: `f${i}`, nome: `Ficha ${i}`, email: "a@teste.local", status: "ativo", unidade: null })),
      profiles: varios(PESSOAS, (i) => perfil({ id: `p${i}`, employee_id: `f${i}` })),
    });
    expect((await listarFichasParaVinculo()).map((f) => f.id)).toEqual([`f${PESSOAS}`]);
    expect((await funcionariosSemLogin()).map((f) => f.id)).toEqual([`f${PESSOAS}`]);
  });
});

it("palavra interna do JavaScript no endereço não vira aviso no login nem na tela do link", async () => {
  abrir({});
  type Tela = { props: { aviso?: unknown; children?: unknown } };
  const textos = (no: unknown): unknown[] => (Array.isArray(no) ? no.flatMap(textos) : no && typeof no === "object" && "props" in no ? [(no as { props: { mensagem?: unknown } }).props.mensagem, ...textos((no as Tela).props.children)] : []);
  for (const erro of ["toString", "constructor"]) {
    const [login, link] = [await PaginaDeLogin({ searchParams: Promise.resolve({ erro }) } as never), await PaginaDoLink({ params: Promise.resolve({ token: "a".repeat(43) }), searchParams: Promise.resolve({ erro }) } as never)];
    expect((login as Tela).props.aviso).toBeUndefined();
    expect(textos(link).filter((m) => typeof m === "function")).toEqual([]);
  }
});
