// Peças dos testes de Chamados e TI. A sessão usada neles é a de verdade (o perfil vem do banco falso): é ela que junta o papel da
// pessoa com o módulo bloqueado. Função que o teste não deu em `rpc` responde como o banco antes da migração: não existe.
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

export const EU = "00000000-0000-4000-8000-000000000001";
export const LOJA = "00000000-0000-4000-8000-00000000000a";
export const OUTRA_LOJA = "00000000-0000-4000-8000-00000000000b";

/** Uma consulta que aceita qualquer filtro e responde sempre com o mesmo erro. */
export function consultaRecusada(code: string, message = "recusada"): object {
  const consulta: object = new Proxy({}, { get: (_, nome) => (nome === "then" ? (ok: (r: unknown) => unknown, erro: (e: unknown) => unknown) => Promise.resolve({ data: null, count: null, error: { message, code } }).then(ok, erro) : () => consulta) });
  return consulta;
}

export type Pessoa = { papel?: string; branch_id?: string | null; admin_sistema?: boolean; equipe_manutencao?: boolean; modulos_bloqueados?: string[] };
/** `semColunas`: colunas que o banco ainda não tem; a consulta que pede uma delas é recusada. `recursos`: os ligados em Administração. */
export type Banco = Opcoes & { semColunas?: string[]; recursos?: string[] };

export function bancoDe(eu: Pessoa = {}, { semColunas = [], recursos = [], ...o }: Banco = {}) {
  const perfil: Linha = { id: EU, nome: "Pessoa de teste", papel: "admin", branch_id: LOJA, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: [], ...eu };
  const falso = supabaseFalso({ ...o, rpc: { recursos_ligados: () => recursos, ...o.rpc }, tabelas: { ...o.tabelas, profiles: [perfil, ...(o.tabelas?.profiles ?? [])] } });
  const from = (tabela: string) => {
    const consulta = falso.from(tabela);
    const recusar = (texto: string) => semColunas.find((c) => texto.includes(c));
    const [select, eq] = [consulta.select.bind(consulta), consulta.eq];
    return Object.assign(consulta, {
      select: (colunas = "*", op?: { count?: string; head?: boolean }) => (recusar(colunas) ? consultaRecusada("42703") : select(colunas, op)),
      eq: (coluna: string, v: unknown) => (recusar(coluna) ? consultaRecusada("42703") : eq(coluna, v)),
    });
  };
  const existe = (nome: string) => nome === "recursos_ligados" || !!o.rpc?.[nome];
  return {
    ...falso,
    from,
    rpc: (nome: string, args: Linha = {}) => (existe(nome) ? falso.rpc(nome, args) : consultaRecusada("PGRST202")),
    auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => ({ error: null }) },
  };
}

export const campos = (c: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(c)) fd.set(k, v);
  return fd;
};

/** O que a ação respondeu, ou para onde ela levou. */
export const rodar = async (acao: () => Promise<unknown>) => {
  try {
    return (await acao()) as { erro?: string; erros?: Record<string, string>; ok?: string } | undefined;
  } catch (e) {
    return { foi: (e as Error).message.replace("REDIRECT ", "") };
  }
};
