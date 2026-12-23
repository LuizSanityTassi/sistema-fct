import { cache } from "react";
import { redirect } from "next/navigation";
import { contar, criarLeitor, dados } from "@/lib/data/consulta";
import { createClient } from "@/lib/supabase/server";
import { normalizarBloqueios, podeAcessar, ROTA_FOLHA_EQUIPE, ROTA_MANUTENCAO, ROTA_MINHAS_VENDAS } from "@/lib/nav";
import { ehCargoAdmin, ehPapel, papelEfetivo, type AppRole } from "@/lib/roles";

export type Sessao = {
  id: string;
  email: string;
  nome: string;
  /** Papel que vale para as PERMISSÕES: "admin" para quem tem a marcação "Administrador do sistema"; "gerente" para o líder de loja. */
  papel: AppRole;
  /** Cargo cadastrado (o que aparece na tela), ex.: TI. */
  cargo: AppRole;
  /** Tem todos os poderes de administrador mantendo o cargo (profiles.admin_sistema). */
  adminSistema: boolean;
  /** Subcargo "Equipe de manutenção" (profiles.equipe_manutencao): atende os chamados de manutenção e abre o painel. */
  equipeManutencao: boolean;
  branchId: string | null;
  /** Coordenador de vendas: a regional que ele coordena (Sul, Serra, Oeste…). */
  regional: string | null;
  /** Telas liberadas para a pessoa além do papel (acesso_telas). */
  telasExtras: string[];
  /** Grupos do menu tirados da pessoa (profiles.modulos_bloqueados), mesmo sendo administrador. */
  bloqueios: string[];
  /** Não deu para conferir se a pessoa tem as telas que dependem do vínculo dela (Folha da equipe, Minhas vendas). */
  acessoIncompleto?: boolean;
};

/**
 * Usuário logado + perfil. Memoizado por requisição: layout e página compartilham a mesma leitura.
 * Se o perfil não puder ser lido, a tela mostra erro com "Tentar de novo". Seguir em frente faria a pessoa virar um usuário
 * comum, sem loja e sem os bloqueios que o administrador marcou.
 */
export const getSessao = cache(async (): Promise<Sessao> => {
  const supabase = await createClient();
  // confere a assinatura do token sem ir ao servidor de login (quem foi desativado cai logo abaixo, pelo perfil)
  const { data: login } = await supabase.auth.getClaims();
  if (!login?.claims) redirect("/login");
  const user = { id: login.claims.sub, email: login.claims.email };

  const [profile, extras] = await Promise.all([
    dados(supabase.from("profiles").select("nome, papel, branch_id, employee_id, ativo, ultimo_acesso, regional, admin_sistema, equipe_manutencao, modulos_bloqueados").eq("id", user.id).maybeSingle()),
    dados(supabase.from("acesso_telas").select("rota").eq("user_id", user.id)),
  ]);

  // Usuário desativado pelo administrador (ou excluído, com o login ainda aberto neste aparelho): encerra a sessão.
  if (!profile?.ativo) {
    await supabase.auth.signOut();
    redirect("/login?erro=inativo");
  }

  // Registra o último acesso no máximo a cada 30 minutos.
  if (!profile.ultimo_acesso || Date.now() - Date.parse(profile.ultimo_acesso) > 30 * 60 * 1000) {
    await supabase.from("profiles").update({ ultimo_acesso: new Date().toISOString() }).eq("id", user.id);
  }

  const cargo: AppRole = ehPapel(profile.papel) ? profile.papel : "usuario";
  const adminSistema = !!profile.admin_sistema && cargo !== "admin";
  const equipeManutencao = !!profile.equipe_manutencao && cargo !== "admin" && !ehCargoAdmin(cargo) && cargo !== "manutencao" && cargo !== "relogio";
  // responsável no cadastro da filial também é gerente, mesmo sem esse papel: vê a Folha da equipe (o papel e o admin já veem)
  let responsavel = false;
  // vendedor com o código do Trier ligado a ele: vê "Minhas vendas" (só a venda dele, pela função vendas_minhas)
  let vendedor = false;
  const { falhas, ler } = criarLeitor("sessao");
  if (cargo !== "relogio") {
    const veFolha = !!profile.employee_id && !adminSistema && cargo !== "admin" && papelEfetivo(cargo) !== "gerente";
    // o código pode estar ligado à ficha de funcionário ou direto ao login (usuário sem ficha no RH)
    const dono = profile.employee_id ? `employee_id.eq.${profile.employee_id},profile_id.eq.${user.id}` : `profile_id.eq.${user.id}`;
    const [folha, vend] = await Promise.all([
      veFolha ? ler("as filiais em que a pessoa é responsável", () => contar(supabase.from("branches").select("id", { count: "exact", head: true }).eq("responsavel_employee_id", profile.employee_id!))) : 0,
      ler("o código de vendedor da pessoa", () => contar(supabase.from("vendas_vendedor_vinculo").select("vendedor_codigo", { count: "exact", head: true }).or(dono))),
    ]);
    responsavel = !!folha;
    vendedor = !!vend;
  }
  return {
    id: user.id,
    email: user.email ?? "",
    nome: profile.nome?.trim() || user.email?.split("@")[0] || "Usuário",
    papel: adminSistema ? "admin" : papelEfetivo(cargo),
    cargo,
    adminSistema,
    equipeManutencao,
    branchId: profile.branch_id ?? null,
    regional: profile.regional ?? null,
    telasExtras: [...extras.map((e) => e.rota), ...(responsavel ? [ROTA_FOLHA_EQUIPE] : []), ...(vendedor ? [ROTA_MINHAS_VENDAS] : []), ...(equipeManutencao ? [ROTA_MANUTENCAO] : [])],
    bloqueios: normalizarBloqueios(profile.modulos_bloqueados),
    acessoIncompleto: falhas.length > 0,
  };
});

/** Telas que dependem de um vínculo lido à parte (responsável pela filial, código de vendedor). */
const TELAS_POR_VINCULO = [ROTA_FOLHA_EQUIPE, ROTA_MINHAS_VENDAS];

/** Leva para a tela "Você não tem acesso", onde a pessoa pode pedir acesso ao administrador. */
export function semAcesso(rota: string): never {
  redirect(`/sem-acesso?rota=${encodeURIComponent(rota)}`);
}

type Acesso = Pick<Sessao, "papel" | "telasExtras" | "bloqueios">;
/** A pessoa abre esta tela? Papel, telas liberadas e módulos bloqueados, como no menu. */
export const podeAbrir = (s: Acesso, rota: string) => podeAcessar(s.papel, rota, s.telasExtras, s.bloqueios);

export const SEM_PERMISSAO = "Você não tem permissão para fazer isso.";

/**
 * Sessão de quem pode agir a partir de uma tela, para Server Actions e rotas de API: esconder a tela não fecha a ação. Volta null
 * para quem não abre a tela (papel ou módulo bloqueado) ou não está em `papeis`, quando gravar é para menos gente do que ver.
 */
export async function sessaoPara(rota: string, papeis?: readonly AppRole[]): Promise<Sessao | null> {
  const sessao = await getSessao();
  return podeAbrir(sessao, rota) && (!papeis || papeis.includes(sessao.papel)) ? sessao : null;
}

/** Bloqueia a página para papéis sem acesso (a mesma regra do menu). Devolve a sessão quando liberado. */
export async function exigirAcesso(rota: string): Promise<Sessao> {
  const sessao = await getSessao();
  if (!podeAbrir(sessao, rota)) {
    // sem a resposta do banco não dá para dizer "você não tem acesso": melhor a tela de erro, que deixa tentar de novo
    if (sessao.acessoIncompleto && TELAS_POR_VINCULO.some((t) => rota === t || rota.startsWith(`${t}/`))) throw new Error(`Não consegui conferir o acesso a ${rota}`);
    semAcesso(rota);
  }
  return sessao;
}
