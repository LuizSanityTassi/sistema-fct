// Usuários fictícios da homologação: um por papel do sistema (src/lib/roles.ts) e os casos especiais.
// Todos entram com a mesma senha. Ela só existe aqui e só vale nesta máquina.
import { cifrar, confirmar, criarUsuario } from "./api/auth.mjs";

export const SENHA = "Homologacao-2026";

/**
 * chave = começo do e-mail (gerente_outra → gerente.outra@homologacao.local).
 * filial = código da filial dele; filiaisExtras = user_branch_access; funcionario = cargo da ficha de RH ligada ao login.
 */
export const USUARIOS = [
  // um por papel
  { chave: "admin", papel: "admin" },
  { chave: "diretor_geral", papel: "diretor_geral" },
  { chave: "diretor_comercial", papel: "diretor_comercial" },
  { chave: "coordenadora_financeira", papel: "coordenadora_financeira" },
  { chave: "coordenadora_rh", papel: "coordenadora_rh_dp" },
  { chave: "consultoria", papel: "consultoria" },
  { chave: "coordenadora_marketing", papel: "coordenadora_marketing" },
  { chave: "rh", papel: "rh" },
  { chave: "ti", papel: "ti" },
  { chave: "financeiro", papel: "financeiro" },
  { chave: "contador", papel: "contador" },
  { chave: "coordenador", papel: "coordenador", regional: "Sul" },
  { chave: "gerente", papel: "gerente", filial: "F001", funcionario: "Gerente de loja" },
  { chave: "lider", papel: "lider_loja", filial: "F002", filiaisExtras: ["F003"], funcionario: "Líder de loja" },
  { chave: "manutencao", papel: "manutencao" },
  { chave: "compras", papel: "compras" },
  // só vê as telas marcadas; papeis_leitura é o que papeisDeLeitura() (src/lib/nav.ts) calcula para estas telas
  {
    chave: "diretor_compras", papel: "diretor_compras", telas: ["/compras", "/compras/agenda", "/compras/notas", "/rh/funcionarios"],
    papeisLeitura: ["compras", "coordenador", "diretor_compras", "gerente", "rh"],
  },
  { chave: "marketing", papel: "marketing" },
  { chave: "usuario", papel: "usuario", filial: "F001", funcionario: "Operador(a) de caixa" },
  { chave: "relogio", papel: "relogio", filial: "F001" },
  // casos especiais
  { chave: "ti_admin", papel: "ti", adminSistema: true, nota: "TI com a marcação Administrador do sistema" },
  { chave: "gerente_outra", papel: "gerente", filial: "F301", funcionario: "Gerente de loja", nota: "gerente de outra filial (outra empresa)" },
  { chave: "coordenador_tres", papel: "coordenador", regional: "Serra", nota: "coordenador com 3 filiais (F101, F102 e F103)" },
  { chave: "bloqueado", papel: "financeiro", bloqueios: ["Comercial", "DDA x Trier"], nota: "bloqueado em dois módulos do menu" },
  { chave: "equipe_manutencao", papel: "usuario", filial: "F002", equipeManutencao: true, nota: "usuário comum com o subcargo Equipe de manutenção" },
  { chave: "desativado", papel: "gerente", filial: "F002", funcionario: "Gerente de loja", ativo: false, nota: "desativado: não consegue entrar" },
].map((u) => ({ ativo: true, ...u, email: `${u.chave.replaceAll("_", ".")}@homologacao.local`, nome: `Teste ${u.chave.replaceAll("_", " ")}` }));

export const usuario = (chave) => USUARIOS.find((u) => u.chave === chave) ?? falta(chave);
const falta = (chave) => {
  throw new Error(`Usuário de teste desconhecido: ${chave}`);
};

/** Cria todas as contas (login + perfil + vínculos). Precisa das filiais e dos funcionários já gravados. */
export async function criarUsuarios(db, ctx) {
  const hash = await cifrar(db, SENHA); // um só cálculo: o bcrypt é lento de propósito
  const usados = new Set();
  const criados = {};
  for (const u of USUARIOS) {
    const id = ctx.id(`usuario:${u.chave}`);
    await criarUsuario(db, { id, email: u.email, hash, dados: { nome: u.nome } }); // o gatilho handle_new_user cria o perfil
    await confirmar(db, id);
    const ficha = u.funcionario && ctx.funcionarios.find((f) => f.filial === u.filial && f.cargo === u.funcionario && f.status === "ativo" && !usados.has(f.id));
    if (u.funcionario && !ficha) throw new Error(`Sem funcionário "${u.funcionario}" livre na ${u.filial} para ${u.chave}`);
    if (ficha) usados.add(ficha.id);
    await db.query(
      `update public.profiles set nome = $2, papel = $3::public.app_role, branch_id = $4, regional = $5, employee_id = $6, admin_sistema = admin_sistema or $7,
              equipe_manutencao = $8, modulos_bloqueados = $9, papeis_leitura = $10, ativo = true where id = $1`,
      [id, u.nome, u.papel, u.filial ? ctx.filiais[u.filial].id : null, u.regional ?? null, ficha?.id ?? null, !!u.adminSistema, !!u.equipeManutencao, u.bloqueios ?? [], u.papeisLeitura ?? []]);
    // em comando à parte: o gatilho t_profile_ativo_login bloqueia o login e derruba as sessões
    if (!u.ativo) await db.query("update public.profiles set ativo = false where id = $1", [id]);
    await ctx.inserir("user_branch_access", (u.filiaisExtras ?? []).map((f) => ({ user_id: id, branch_id: ctx.filiais[f].id })));
    await ctx.inserir("acesso_telas", (u.telas ?? []).map((rota) => ({ user_id: id, rota, concedido_por: ctx.id("usuario:admin") })));
    criados[u.chave] = { ...u, id, branch_id: u.filial ? ctx.filiais[u.filial].id : null, employee_id: ficha?.id ?? null };
  }
  return criados;
}
