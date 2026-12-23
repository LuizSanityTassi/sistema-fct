// Peças dos testes de Recursos Humanos. A sessão usada neles é a de verdade (o perfil vem do banco falso): é ela que junta o papel
// da pessoa com o módulo bloqueado.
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

type Pessoa = { papel: AppRole; bloqueios?: string[]; rpc?: Record<string, (a: Linha) => unknown>; semFuncao?: string[] } & Omit<Opcoes, "rpc">;

/**
 * Quem está usando o portal e o que há no banco. `mudancas()` diz o que a ação gravou (tabela ou função do banco); `semFuncao` são as
 * funções de uma migração que ainda não foi aplicada.
 */
export function entrar({ papel, bloqueios = [], tabelas = {}, rpc = {}, semFuncao = [], ...opcoes }: Pessoa) {
  const chamadas: { funcao: string; valores: Linha }[] = [];
  const falso = supabaseFalso({
    ...opcoes,
    tabelas: {
      ...tabelas,
      acesso_telas: [],
      vendas_vendedor_vinculo: [],
      profiles: [{ id: EU, nome: "Pessoa de teste", papel, branch_id: LOJA, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: bloqueios }],
    },
    rpc: Object.fromEntries(Object.entries(rpc).map(([nome, fn]) => [nome, (a: Linha) => (chamadas.push({ funcao: nome, valores: a }), fn(a))])),
  });
  const banco = {
    ...falso,
    rpc: (nome: string, a: Linha = {}) =>
      semFuncao.includes(nome) ? Promise.resolve({ data: null, count: null, error: { code: "PGRST202", message: `Could not find the function public.${nome} in the schema cache` } }) : falso.rpc(nome, a),
    auth: {
      getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }),
      getUser: async () => ({ data: { user: { id: EU } } }),
      signOut: async () => ({ error: null }),
    },
  };
  return { banco, chamadas, gravacoes: falso.gravacoes, arquivos: falso.arquivos, mudancas: () => [...falso.gravacoes.map((g) => g.tabela), ...chamadas.map((c) => c.funcao), ...Object.keys(falso.arquivos)] };
}
