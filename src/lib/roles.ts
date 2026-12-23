// Papéis do sistema — espelham o enum `app_role` do Postgres (supabase/migrations/0001_core_schema.sql).
export const PAPEIS = ["admin", "diretor_geral", "diretor_comercial", "coordenadora_financeira", "coordenadora_rh_dp", "consultoria", "coordenadora_marketing", "rh", "ti", "financeiro", "contador", "coordenador", "gerente", "lider_loja", "manutencao", "compras", "diretor_compras", "marketing", "usuario", "relogio"] as const;
export type AppRole = (typeof PAPEIS)[number];

export const PAPEL_LABEL: Record<AppRole, string> = {
  admin: "Administrador",
  diretor_geral: "Diretor Geral",
  diretor_comercial: "Diretor Comercial",
  coordenadora_financeira: "Coordenadora Financeira",
  coordenadora_rh_dp: "Coordenadora RH/DP",
  consultoria: "Consultoria",
  coordenadora_marketing: "Coordenadora Marketing",
  rh: "RH",
  ti: "TI",
  financeiro: "Financeiro",
  contador: "Contador",
  coordenador: "Coordenador de vendas",
  gerente: "Gerente",
  lider_loja: "Líder de loja",
  manutencao: "Manutenção",
  compras: "Compras",
  diretor_compras: "Diretor de Compras",
  marketing: "Marketing",
  usuario: "Usuário",
  relogio: "Relógio de ponto",
};

/** Cargos que têm tudo do Administrador, com o nome próprio do cargo (no banco, `admin_sistema` — migrações 0220 e 0221). */
export const CARGOS_ADMIN: readonly string[] = ["diretor_geral", "diretor_comercial", "coordenadora_financeira", "coordenadora_rh_dp", "consultoria", "coordenadora_marketing"];
export function ehCargoAdmin(papel: string | null | undefined) {
  return !!papel && CARGOS_ADMIN.includes(papel);
}

/** Como o cargo aparece na tela: "TI · administrador do sistema" para quem tem a marcação. */
export function rotuloCargo(cargo: AppRole, adminSistema = false, equipeManutencao = false) {
  return `${PAPEL_LABEL[cargo]}${adminSistema && !ehCargoAdmin(cargo) ? " · administrador do sistema" : ""}${equipeManutencao ? " · equipe de manutenção" : ""}`;
}

export function ehPapel(valor: unknown): valor is AppRole {
  return typeof valor === "string" && (PAPEIS as readonly string[]).includes(valor);
}

/**
 * Papel que vale para as permissões. Líder de loja tem as mesmas permissões do gerente (no banco, `tem_papel('gerente')`
 * também responde sim para ele — migração 0148); o cargo dele continua "Líder de loja", um nível abaixo do gerente.
 * Os cargos de CARGOS_ADMIN valem como administrador.
 */
export function papelEfetivo(papel: AppRole): AppRole {
  if (ehCargoAdmin(papel)) return "admin";
  return papel === "lider_loja" ? "gerente" : papel;
}

/** Papel que vale para uma pessoa lida do cadastro (profiles), já com a marcação "Administrador do sistema": o mesmo cálculo da sessão. */
export function papelDoPerfil(perfil: { papel: AppRole; admin_sistema: boolean }): AppRole {
  return perfil.admin_sistema ? "admin" : papelEfetivo(perfil.papel);
}

/** Pode tudo no portal: cargo Administrador, um dos cargos de CARGOS_ADMIN ou a marcação "Administrador do sistema". */
export function temPoderesDeAdmin(papel: AppRole, adminSistema: boolean) {
  return papelDoPerfil({ papel, admin_sistema: adminSistema }) === "admin";
}

/** Gerente ou líder de loja (quem cuida da loja no dia a dia). */
export function cuidaDaLoja(papel: string | null | undefined) {
  return papel === "gerente" || papel === "lider_loja";
}
