// Peças dos testes de Administração e segurança. A sessão usada neles é a de verdade (o perfil vem do banco falso): é ela que junta
// o papel da pessoa com o módulo bloqueado.
import type { AppRole } from "@/lib/roles";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

export const EU = "00000000-0000-4000-8000-000000000001";
export const PESSOA = "00000000-0000-4000-8000-000000000002";
export const NOVA = "00000000-0000-4000-8000-000000000003";
export const LOJA = "00000000-0000-4000-8000-0000000000b1";
export const OUTRA_LOJA = "00000000-0000-4000-8000-0000000000b2";
export const TERCEIRA_LOJA = "00000000-0000-4000-8000-0000000000b3";

export function formulario(campos: Record<string, string | string[]> = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) for (const um of [v].flat()) fd.append(k, um);
  return fd;
}

/** Perfil com todas as colunas que as telas leem. */
export const perfil = (p: Linha): Linha => ({
  nome: "Pessoa de teste", email: `${p.id}@teste.local`, papel: "usuario", branch_id: null, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null,
  admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: [], papeis_leitura: [], convite_enviado_em: null, created_at: "2026-01-01T12:00:00Z", unidade: null, ...p,
});

/** Uma consulta que aceita qualquer filtro e responde sempre com o mesmo erro. */
function recusada(code: string): object {
  const consulta: object = new Proxy({}, { get: (_, nome) => (nome === "then" ? (ok: (r: unknown) => unknown) => Promise.resolve({ data: null, count: null, error: { message: "não existe", code } }).then(ok) : () => consulta) });
  return consulta;
}

/** `semColunas`: colunas que o banco ainda não tem. Função que não está em `rpc` também não existe: é o banco antes da migração. */
type Pessoa = { papel?: AppRole; bloqueios?: string[]; auth?: object; semColunas?: string[] } & Opcoes;

/** Banco falso com a pessoa logada (administrador, se o teste não disser outra coisa). `gravou()` = o que a ação mexeu, fora a auditoria. */
export function entrar({ papel = "admin", bloqueios = [], auth = {}, tabelas = {}, semColunas = [], ...opcoes }: Pessoa = {}) {
  const eu = perfil({ id: EU, nome: "Administrador de teste", papel, modulos_bloqueados: bloqueios });
  Object.assign(tabelas, { profiles: [eu, ...(tabelas.profiles ?? [])] });
  const falso = supabaseFalso({ ...opcoes, tabelas });
  return {
    ...falso,
    from: (tabela: string) => {
      const consulta = falso.from(tabela);
      const select = consulta.select.bind(consulta);
      return Object.assign(consulta, { select: (colunas = "*", op?: { count?: string; head?: boolean }) => (semColunas.some((c) => colunas.includes(c)) ? recusada("42703") : select(colunas, op)) });
    },
    rpc: (nome: string, args: Linha = {}) => (opcoes.rpc?.[nome] ? falso.rpc(nome, args) : recusada("PGRST202")),
    tabelas,
    auth: {
      getClaims: async () => ({ data: { claims: { sub: EU, email: "eu@teste.local" } } }),
      signOut: async () => ({ error: null }),
      ...auth,
    },
    gravou: () => falso.gravacoes.filter((g) => g.tabela !== "audit_logs" && g.linhas > 0).map((g) => g.tabela),
    registros: () => falso.gravacoes.filter((g) => g.tabela === "audit_logs").flatMap((g) => g.valores),
    linha: (tabela: string, id: string) => tabelas[tabela]?.find((l) => l.id === id),
  };
}

/** Troca de tela feita pela ação: o teste recebe o endereço como erro. */
export const irPara = {
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${decodeURIComponent(para)}`);
  },
};
