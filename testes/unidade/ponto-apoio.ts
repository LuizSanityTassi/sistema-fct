// Peças dos testes do ponto. A sessão usada neles é a de verdade (o perfil vem do banco falso): é ela que junta o papel da pessoa com
// a tela liberada e o módulo bloqueado.
import type { AppRole } from "@/lib/roles";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

export const EU = "00000000-0000-4000-8000-000000000001";
export const FUNC = "00000000-0000-4000-8000-0000000000a1";
export const LOJA = "00000000-0000-4000-8000-0000000000b1";

export function formulario(campos: Record<string, string | Blob>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  return fd;
}

/** O que uma função do banco responde quando recusa ou falha (código do Postgres ou do PostgREST, e a dica que vai para a tela). */
export class ErroDoBanco {
  constructor(
    readonly message: string,
    readonly code = "P0001",
    readonly hint: string | null = null,
  ) {}
}

/** Uma consulta que aceita qualquer filtro e responde sempre com o mesmo erro. */
function consultaRecusada(error: { message: string; code: string }): object {
  const consulta: object = new Proxy({}, { get: (_, nome) => (nome === "then" ? (ok: (r: unknown) => unknown, erro: (e: unknown) => unknown) => Promise.resolve({ data: null, count: null, error }).then(ok, erro) : () => consulta) });
  return consulta;
}

type Pessoa = {
  papel: AppRole;
  adminSistema?: boolean;
  bloqueios?: string[];
  telas?: string[];
  employeeId?: string;
  rpc?: Record<string, (a: Linha) => unknown>;
  /** Colunas que o banco ainda não tem: a consulta que pede uma delas é recusada. */
  semColunas?: string[];
  /** Tabelas que o banco ainda não tem. */
  semTabelas?: string[];
} & Omit<Opcoes, "rpc">;

/** Quem está usando o portal e o que há no banco. Função que não está em `rpc` é função que o banco não tem (migração não aplicada). */
export function entrar({ papel, adminSistema = false, bloqueios = [], telas = [], employeeId, tabelas = {}, rpc = {}, semColunas = [], semTabelas = [], ...opcoes }: Pessoa) {
  const chamadas: { pela: "pessoa" | "servico"; funcao: string; valores: Linha }[] = [];
  const falso = supabaseFalso({
    ...opcoes,
    tabelas: Object.assign(tabelas, {
      acesso_telas: telas.map((rota) => ({ user_id: EU, rota })),
      vendas_vendedor_vinculo: [],
      profiles: [{ id: EU, nome: "Pessoa de teste", papel, branch_id: LOJA, employee_id: employeeId ?? null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: adminSistema, equipe_manutencao: false, modulos_bloqueados: bloqueios }],
    }),
  });
  const from = (tabela: string) => {
    if (semTabelas.includes(tabela)) return consultaRecusada({ message: `Could not find the table 'public.${tabela}' in the schema cache`, code: "PGRST205" });
    const consulta = falso.from(tabela);
    const select = consulta.select.bind(consulta);
    return Object.assign(consulta, {
      select: (colunas = "*", op?: { count?: string; head?: boolean }) => {
        const falta = semColunas.find((c) => colunas.includes(c));
        return falta ? consultaRecusada({ message: `column ${tabela}.${falta} does not exist`, code: "42703" }) : select(colunas, op);
      },
    });
  };
  const cliente = (pela: "pessoa" | "servico") => ({
    ...falso,
    from,
    auth: {
      getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }),
      signOut: async () => ({ error: null }),
    },
    rpc: (nome: string, args: Linha = {}) => {
      chamadas.push({ pela, funcao: nome, valores: args });
      const r = rpc[nome] ? rpc[nome](args) : new ErroDoBanco(`Could not find the function public.${nome} in the schema cache`, "PGRST202");
      if (r instanceof ErroDoBanco) return Promise.resolve({ data: null, count: null, error: { message: r.message, code: r.code, hint: r.hint } });
      return supabaseFalso({ rpc: { [nome]: () => r } }).rpc(nome, args);
    },
  });
  return { banco: cliente("pessoa"), servico: cliente("servico"), chamadas, funcoes: () => chamadas.map((c) => c.funcao), gravacoes: falso.gravacoes, arquivos: falso.arquivos };
}
