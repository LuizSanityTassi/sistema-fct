// Peças dos testes de Operações. A sessão usada neles é a de verdade (o perfil vem do banco falso): é ela que junta o papel da
// pessoa com o módulo bloqueado.
import type { AppRole } from "@/lib/roles";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

export const EU = "00000000-0000-4000-8000-000000000001";
export const OUTRA_PESSOA = "00000000-0000-4000-8000-000000000002";
export const LOJA = "00000000-0000-4000-8000-0000000000a1";
export const OUTRA_LOJA = "00000000-0000-4000-8000-0000000000a2";

export function formulario(campos: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  return fd;
}

type Pessoa = { papel: AppRole; bloqueios?: string[]; regional?: string } & Opcoes;

/**
 * Banco falso com a pessoa logada. `gravou()` diz as tabelas que a ação mexeu, fora a auditoria. Função que o teste não deu em
 * `rpc` responde como o banco antes da migração: não existe.
 */
export function entrar({ papel, bloqueios = [], regional, tabelas = {}, ...opcoes }: Pessoa) {
  const perfil = { id: EU, nome: "Pessoa de teste", papel, branch_id: LOJA, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: regional ?? null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: bloqueios };
  const falso = supabaseFalso({ ...opcoes, tabelas: Object.assign(tabelas, { profiles: [perfil] }) });
  const semMigracao = { data: null, count: null, error: { code: "PGRST202", message: "Could not find the function" } };
  return {
    ...falso,
    rpc: (nome: string, args: Linha = {}) =>
      opcoes.rpc?.[nome] || opcoes.falhar?.({ tabela: `rpc:${nome}`, colunas: "*", contagem: false, filtros: [], operacao: "ler" }) ? falso.rpc(nome, args) : Promise.resolve(semMigracao),
    auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => ({ error: null }) },
    gravou: () => falso.gravacoes.filter((g) => g.tabela !== "audit_logs" && g.linhas > 0).map((g) => g.tabela),
    linha: (tabela: string, id: string) => tabelas[tabela]?.find((l) => l.id === id),
  };
}
