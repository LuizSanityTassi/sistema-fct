"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ResultadoAcao } from "@/components/layout/confirmar-acao";
import { diferencas, registrarAuditoria } from "@/lib/auditoria";
import { enviarLinksAcesso, perfilPorEmail, smtpPronto } from "@/lib/auth/acesso-link";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { ehUuid } from "@/lib/data/filiais";
import { convitesPendentes } from "@/lib/data/usuarios";
import { filtrarTelasEscolhiveis, MODULOS_BLOQUEAVEIS, PAPEL_TELAS_ESCOLHIDAS, papeisDeLeitura } from "@/lib/nav";
import { contar, mensagemDoErro } from "@/lib/data/consulta";
import { ehCargoAdmin, PAPEIS, temPoderesDeAdmin } from "@/lib/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type EstadoUsuario = {
  erro?: string;
  erros?: Record<string, string>;
  ok?: string;
};

function texto(fd: FormData, nome: string) {
  const v = fd.get(nome);
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

function errosDoZod(e: z.ZodError) {
  const { fieldErrors } = z.flattenError(e);
  const erros: Record<string, string> = {};
  for (const [campo, mensagens] of Object.entries(fieldErrors)) {
    const primeira = (mensagens as string[] | undefined)?.[0];
    if (primeira) erros[campo] = primeira;
  }
  return erros;
}

async function origem() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Coordenador precisa de uma regional que exista nas lojas; os outros papéis ficam sem regional. */
async function regionalDoPapel(papel: string, bruto: string | undefined): Promise<{ regional: string | null } | { erro: string }> {
  if (papel !== "coordenador") return { regional: null };
  if (!bruto) return { erro: "Escolha a regional que ele coordena." };
  const supabase = await createClient();
  try {
    const lojas = await contar(supabase.from("branches").select("id", { count: "exact", head: true }).eq("regional", bruto));
    return lojas ? { regional: bruto } : { erro: "Nenhuma loja nessa regional." };
  } catch (e) {
    return { erro: `Não foi possível conferir a regional: ${mensagemDoErro(e)}` };
  }
}

/** Quem passa a ter todos os poderes de administrador precisa da confirmação marcada na tela; sem ela, nada é gravado. */
const PEDIR_CONFIRMACAO: EstadoUsuario = {
  erro: "Confira os campos destacados.",
  erros: { confirma_admin: "Marque esta confirmação para dar todos os poderes de administrador." },
};
const faltaConfirmar = (fd: FormData) => fd.get("confirma_admin") !== "on";

/**
 * Diretor de Compras: as telas marcadas viram as linhas de acesso_telas da pessoa (só consulta). Tira as desmarcadas e
 * põe as novas; devolve o que ficou. Em outro papel não mexe (o Fluxo de caixa compartilhado continua como estava).
 */
async function gravarTelas(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, telas: string[], concedidoPor: string) {
  const { data: atuais, error } = await supabase.from("acesso_telas").select("rota").eq("user_id", userId);
  if (error) return { erro: error.message, antes: [] as string[] };
  const antes = (atuais ?? []).map((t) => t.rota).sort();
  const sair = antes.filter((r) => !telas.includes(r));
  const entrar = telas.filter((r) => !antes.includes(r));
  if (sair.length) {
    const { error: e } = await supabase.from("acesso_telas").delete().eq("user_id", userId).in("rota", sair);
    if (e) return { erro: e.message, antes };
  }
  if (entrar.length) {
    const { error: e } = await supabase.from("acesso_telas").insert(entrar.map((rota) => ({ user_id: userId, rota, pode_editar: false, concedido_por: concedidoPor })));
    if (e) return { erro: e.message, antes };
  }
  return { erro: null, antes };
}

/** Só administrador, e com o módulo Administração liberado para ele. */
const exigirAdmin = () => sessaoPara("/configuracoes/usuarios", ["admin"]);

/** Volta para a lista com o resultado; se a mudança ficou fora da auditoria, a lista também avisa. */
const voltarParaLista = (resultado: string, registrou: boolean) => redirect(`/configuracoes/usuarios?${resultado}=1${registrou ? "" : "&sem_registro=1"}`);

// ---------- convidar ----------

const esquemaConvite = z.object({
  email: z.email({ error: "E-mail inválido." }).transform((e) => e.toLowerCase()),
  nome: z.string({ error: "Informe o nome." }).trim().min(2, "Mínimo de 2 caracteres.").max(80, "Máximo de 80 caracteres."),
  papel: z.enum(PAPEIS, { error: "Escolha o papel." }),
  branch_id: z.uuid({ error: "Unidade inválida." }).optional(),
});

/** Com ficha do RH escolhida, o nome vem da ficha, que aceita até 120 caracteres: o convite aceita o mesmo. */
const esquemaConviteComFicha = esquemaConvite.extend({
  nome: z.string({ error: "Informe o nome." }).trim().min(2, "Mínimo de 2 caracteres.").max(120, "Máximo de 120 caracteres."),
});

/**
 * Ficha do RH escolhida no convite: tem que existir, não estar desligada e não estar ligada a outro usuário.
 * Roda ANTES de criar o login, para um erro aqui não deixar conta órfã.
 */
async function fichaDoConvite(fichaId: string): Promise<{ ficha: { id: string; nome: string } } | { erro: string }> {
  if (!ehUuid(fichaId)) return { erro: "Ficha do RH inválida. Escolha o nome de novo na lista." };
  const supabase = await createClient();
  const [{ data: ficha, error }, { data: outro, error: erroOutro }] = await Promise.all([
    supabase.from("employees").select("id, nome, status").eq("id", fichaId).maybeSingle(),
    supabase.from("profiles").select("nome").eq("employee_id", fichaId).maybeSingle(),
  ]);
  if (error || erroOutro) return { erro: `Não foi possível conferir a ficha do RH: ${(error ?? erroOutro)?.message}` };
  if (!ficha) return { erro: "Ficha do RH não encontrada. Escolha o nome de novo na lista." };
  if (ficha.status === "desligado") return { erro: "Essa ficha do RH está desligada." };
  if (outro) return { erro: `Esse funcionário já está ligado ao usuário ${outro.nome || "(sem nome)"}.` };
  return { ficha: { id: ficha.id, nome: ficha.nome } };
}

/**
 * O Supabase não criou o login. E-mail que já tem conta vira aviso no próprio campo: a conta pode ser de um convite que
 * parou no meio, e aí o caminho é completar o cadastro, não convidar de novo.
 */
function erroDoConvite(error: { code?: string; message: string } | null): EstadoUsuario {
  if (error?.code === "email_exists")
    return { erro: "Confira os campos destacados.", erros: { email: "Este e-mail já tem conta. Procure a pessoa na lista de usuários para completar o cadastro ou enviar o convite." } };
  return { erro: `Não foi possível convidar: ${error?.message ?? "erro desconhecido"}` };
}

/** Convida por e-mail (Supabase Auth, chave service_role só no servidor) e define papel/unidade. Só admin. */
export async function convidarUsuario(_prev: EstadoUsuario, fd: FormData): Promise<EstadoUsuario> {
  const sessao = await exigirAdmin();
  if (!sessao) return { erro: SEM_PERMISSAO };
  // só o servidor do portal cria conta: o cadastro aberto do Supabase fica desligado (README)
  const admin = createAdminClient();
  if (!admin) return { erro: "Falta a variável SUPABASE_SERVICE_ROLE_KEY no servidor. Sem ela o portal não cria contas: veja como colocar em Administração → Integrações." };

  // ficha do RH escolhida no campo Nome: liga o usuário a ela e o nome passa a ser o da ficha
  const fichaTexto = texto(fd, "employee_id");
  let fichaId: string | null = null;
  let nome = texto(fd, "nome");
  if (fichaTexto) {
    const f = await fichaDoConvite(fichaTexto);
    if ("erro" in f) return { erro: "Confira os campos destacados.", erros: { employee_id: f.erro } };
    fichaId = f.ficha.id;
    nome = f.ficha.nome;
  }

  const r = (fichaId ? esquemaConviteComFicha : esquemaConvite).safeParse({
    email: texto(fd, "email"),
    nome,
    papel: texto(fd, "papel"),
    branch_id: texto(fd, "branch_id"),
  });
  if (!r.success) return { erro: "Confira os campos destacados.", erros: errosDoZod(r.error) };
  const adminSistema = ehCargoAdmin(r.data.papel) || (r.data.papel !== "admin" && fd.get("admin_sistema") === "on");
  if (temPoderesDeAdmin(r.data.papel, adminSistema) && faltaConfirmar(fd)) return PEDIR_CONFIRMACAO;
  const reg = await regionalDoPapel(r.data.papel, texto(fd, "regional"));
  if ("erro" in reg) return { erro: "Confira os campos destacados.", erros: { regional: reg.erro } };
  const filiaisConvite = [...new Set(fd.getAll("filiais").filter((v): v is string => typeof v === "string" && ehUuid(v)))];

  const destino = `${await origem()}/auth/confirm?next=/auth/atualizar-senha`;
  const linkProprio = await smtpPronto(admin);
  // Com a caixa de e-mail do sistema: cria o login sem e-mail do Supabase; o convite (link que não expira) sai no fim.
  // Sem ela: convite oficial do Supabase (e-mail "você foi convidado").
  const { data: conta, error: erroConta } = linkProprio
    ? await admin.auth.admin.createUser({ email: r.data.email, email_confirm: false, user_metadata: { nome: r.data.nome } })
    : await admin.auth.admin.inviteUserByEmail(r.data.email, { data: { nome: r.data.nome }, redirectTo: destino });
  if (erroConta || !conta.user) return erroDoConvite(erroConta);
  const userId = conta.user.id;

  // O gatilho handle_new_user já criou o perfil, desativado; aqui a conta passa a valer, com papel e unidade.
  const supabase = await createClient();
  const telasConvite = r.data.papel === PAPEL_TELAS_ESCOLHIDAS ? filtrarTelasEscolhiveis(fd.getAll("telas")) : [];
  const perfil = {
    ativo: true,
    nome: r.data.nome,
    papel: r.data.papel,
    admin_sistema: adminSistema,
    equipe_manutencao: podeTerEquipeManutencao(r.data.papel) && fd.get("equipe_manutencao") === "on",
    branch_id: r.data.branch_id ?? null,
    regional: reg.regional,
    papeis_leitura: r.data.papel === PAPEL_TELAS_ESCOLHIDAS ? papeisDeLeitura(telasConvite) : [],
  };
  const { data: ajustado, error: erroPerfil } = await supabase
    .from("profiles")
    .update({ ...perfil, employee_id: fichaId })
    .eq("id", userId)
    .select("id");
  let vinculoPerdido = false;
  if (erroPerfil?.code === "23505" && fichaId) {
    // outra pessoa ligou a mesma ficha entre a conferência e agora (employee_id é único): o login já existe, então
    // grava o perfil sem o vínculo, segue com o convite e avisa no fim, em vez de deixar a conta com o perfil padrão
    const { error: erroSemFicha } = await supabase.from("profiles").update(perfil).eq("id", userId);
    if (erroSemFicha) return { erro: `Conta criada, mas o perfil não pôde ser ajustado: ${erroSemFicha.message}` };
    fichaId = null;
    vinculoPerdido = true;
  } else if (erroPerfil) return { erro: `Conta criada, mas o perfil não pôde ser ajustado: ${erroPerfil.message}` };
  else if (!ajustado.length) return { erro: "Conta criada, mas o perfil não pôde ser ajustado, e a pessoa ainda não consegue entrar. Abra o usuário na lista, confira o papel e marque “Acesso ativo”." };
  // a conta já existe com o cargo dela: se telas ou filiais falharem, o convite ainda fica na auditoria antes de avisar
  let falha: string | null = null;
  if (telasConvite.length) {
    const t = await gravarTelas(supabase, userId, telasConvite, sessao.id);
    if (t.erro) falha = `Conta criada, mas as telas não foram gravadas: ${t.erro}`;
  }
  if (!falha && filiaisConvite.length && r.data.papel !== "coordenador") {
    const { error: erroAcesso } = await supabase.from("user_branch_access").insert(filiaisConvite.map((branch_id) => ({ user_id: userId, branch_id })));
    if (erroAcesso) falha = `Conta criada, mas as outras filiais não foram gravadas: ${erroAcesso.message}`;
  }

  const registrou = await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "convidar",
    entidade: "profiles",
    registroId: userId,
    novo: {
      email: r.data.email,
      nome: r.data.nome,
      papel: r.data.papel,
      admin_sistema: perfil.admin_sistema,
      equipe_manutencao: perfil.equipe_manutencao,
      branch_id: r.data.branch_id ?? null,
      employee_id: fichaId,
      regional: reg.regional,
      filiais_adicionais: filiaisConvite,
      telas: telasConvite,
      ...(falha && { falha }),
    },
  });
  if (falha) return { erro: falha };
  revalidatePath("/configuracoes/usuarios");
  if (linkProprio) {
    const env = await enviarLinksAcesso(admin, [{ id: userId, nome: r.data.nome, email: r.data.email }], "convite", await origem(), sessao.id);
    if (!env.enviados.length) return { erro: `Conta criada, mas o e-mail do convite não saiu (${env.falhas[0] ?? "caixa de e-mail sem configuração"}). Use “Enviar convite” na lista.` };
    await supabase.from("profiles").update({ convite_enviado_em: new Date().toISOString() }).eq("id", userId);
  }
  if (vinculoPerdido)
    return { erro: "Convite feito, mas sem o vínculo com a ficha do RH: essa ficha acabou de ser ligada a outro usuário. Não convide de novo; abra o usuário na lista para conferir." };
  return voltarParaLista("convidado", registrou);
}

// ---------- editar ----------

const esquemaUsuario = z.object({
  nome: z.string({ error: "Informe o nome." }).trim().min(2, "Mínimo de 2 caracteres.").max(80, "Máximo de 80 caracteres."),
  papel: z.enum(PAPEIS, { error: "Escolha o papel." }),
  branch_id: z.uuid({ error: "Unidade inválida." }).optional(),
});

export async function salvarUsuario(id: string, _prev: EstadoUsuario, fd: FormData): Promise<EstadoUsuario> {
  const sessao = await exigirAdmin();
  if (!sessao) return { erro: SEM_PERMISSAO };
  if (!ehUuid(id)) return { erro: "Usuário inválido." };

  const r = esquemaUsuario.safeParse({ nome: texto(fd, "nome"), papel: texto(fd, "papel"), branch_id: texto(fd, "branch_id") });
  if (!r.success) return { erro: "Confira os campos destacados.", erros: errosDoZod(r.error) };
  const reg = await regionalDoPapel(r.data.papel, texto(fd, "regional"));
  if ("erro" in reg) return { erro: "Confira os campos destacados.", erros: { regional: reg.erro } };
  const ativo = fd.get("ativo") === "on";
  const filiais = fd.getAll("filiais").filter((v): v is string => typeof v === "string" && ehUuid(v));

  // cargo Administrador já tem tudo; nos outros cargos vale a marcação "Administrador do sistema"
  const admin_sistema = ehCargoAdmin(r.data.papel) || (r.data.papel !== "admin" && fd.get("admin_sistema") === "on");
  if (id === sessao.id) {
    if (r.data.papel !== "admin" && !admin_sistema) return { erro: "Para trocar o seu próprio cargo, mantenha marcado “Administrador do sistema” (senão você perde o acesso de administrador)." };
    if (!ativo) return { erro: "Você não pode desativar o seu próprio usuário." };
  }

  const supabase = await createClient();
  const [{ data: atual, error: erroAtual }, { data: acessosAtuais, error: erroAcessos }] = await Promise.all([
    supabase.from("profiles").select("id, nome, papel, admin_sistema, equipe_manutencao, branch_id, ativo, employee_id, regional, modulos_bloqueados, papeis_leitura").eq("id", id).maybeSingle(),
    supabase.from("user_branch_access").select("branch_id").eq("user_id", id),
  ]);
  if (erroAtual || erroAcessos) return { erro: `Não foi possível ler o cadastro atual, e nada foi alterado: ${(erroAtual ?? erroAcessos)?.message}` };
  if (!atual) return { erro: "Usuário não encontrado." };
  if (temPoderesDeAdmin(r.data.papel, admin_sistema) && !temPoderesDeAdmin(atual.papel, atual.admin_sistema) && faltaConfirmar(fd)) return PEDIR_CONFIRMACAO;

  const empTexto = texto(fd, "employee_id") ?? "";
  const employee_id = fd.has("employee_id") ? (ehUuid(empTexto) ? empTexto : null) : atual.employee_id;
  if (employee_id && employee_id !== atual.employee_id) {
    const { data: outro } = await supabase.from("profiles").select("nome").eq("employee_id", employee_id).neq("id", id).maybeSingle();
    if (outro) return { erro: `Esse funcionário já está ligado ao usuário ${outro.nome || "(sem nome)"}.` };
  }
  // módulos tirados da pessoa (o próprio usuário não mexe nos dele: o campo nem aparece)
  const modulos_bloqueados = id === sessao.id ? atual.modulos_bloqueados : [...new Set(fd.getAll("modulos_bloqueados").filter((v): v is string => typeof v === "string" && MODULOS_BLOQUEAVEIS.includes(v)))];
  // Diretor de Compras: o que ele vê são as telas marcadas; os dados que pode LER saem delas (papeis_leitura)
  const ehDiretorCompras = r.data.papel === PAPEL_TELAS_ESCOLHIDAS;
  const telas = ehDiretorCompras ? filtrarTelasEscolhiveis(fd.getAll("telas")) : [];
  const papeis_leitura = ehDiretorCompras ? papeisDeLeitura(telas) : [];
  // subcargo Equipe de manutenção: não se aplica a quem já é Administrador, Manutenção ou relógio
  const equipe_manutencao = podeTerEquipeManutencao(r.data.papel) && fd.get("equipe_manutencao") === "on";
  const patch = { nome: r.data.nome, papel: r.data.papel, admin_sistema, equipe_manutencao, branch_id: r.data.branch_id ?? null, ativo, employee_id, regional: reg.regional, modulos_bloqueados, papeis_leitura };
  const { error } = await supabase.from("profiles").update(patch).eq("id", id);
  if (error) return { erro: `Não foi possível salvar: ${error.message}` };

  // telas: no diretor, grava as marcadas; deixando de ser diretor, as telas dele saem junto
  let telasAntes: string[] = [];
  if (ehDiretorCompras || atual.papel === PAPEL_TELAS_ESCOLHIDAS) {
    const t = await gravarTelas(supabase, id, telas, sessao.id);
    if (t.erro) return { erro: `Perfil salvo, mas as telas falharam: ${t.erro}` };
    telasAntes = t.antes;
  }

  const antes = (acessosAtuais ?? []).map((a) => a.branch_id).sort();
  // coordenador enxerga pela regional: lojas avulsas não se aplicam
  const depois = r.data.papel === "coordenador" ? [] : [...new Set(filiais)].sort();
  if (antes.join(",") !== depois.join(",")) {
    await supabase.from("user_branch_access").delete().eq("user_id", id);
    if (depois.length > 0) {
      const { error: erroAcesso } = await supabase.from("user_branch_access").insert(depois.map((branch_id) => ({ user_id: id, branch_id })));
      if (erroAcesso) return { erro: `Perfil salvo, mas as unidades adicionais falharam: ${erroAcesso.message}` };
    }
  }

  // comitê do canal de denúncias
  let registrou = true;
  const querComite = fd.get("responde_denuncias") === "on";
  const { data: noComite } = await supabase.from("denuncia_responsaveis").select("user_id").eq("user_id", id).maybeSingle();
  if (querComite !== !!noComite) {
    const { error: erroComite } = querComite
      ? await supabase.from("denuncia_responsaveis").insert({ user_id: id, liberado_por: sessao.id })
      : await supabase.from("denuncia_responsaveis").delete().eq("user_id", id);
    if (erroComite) return { erro: `Perfil salvo, mas o acesso ao canal de denúncias falhou: ${erroComite.message}` };
    registrou = await registrarAuditoria(supabase, { userId: sessao.id, acao: querComite ? "criar" : "excluir", entidade: "denuncia_responsaveis", registroId: id, novo: { comite: querComite } });
  }

  const dif = diferencas({ ...atual, filiais_adicionais: antes, telas: telasAntes }, { ...patch, filiais_adicionais: depois, telas: ehDiretorCompras || telasAntes.length ? telas : telasAntes });
  const registrouPerfil = await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: !atual.ativo && ativo ? "reativar" : atual.ativo && !ativo ? "inativar" : "editar",
    entidade: "profiles",
    registroId: id,
    anterior: dif.anterior,
    novo: dif.novo,
  });
  revalidatePath("/configuracoes/usuarios");
  return voltarParaLista("salvo", registrou && registrouPerfil);
}

// ---------- convites dos logins criados sem e-mail ----------

export type EstadoConvites = { erro?: string; ok?: string; falhas?: string[] };

/** Para no meio se o tempo da função for acabar (Vercel corta em 300 s) — o resto fica pendente para o próximo clique. */
const PRAZO_CONVITES_MS = 240_000;

/**
 * Manda o e-mail "Boas-vindas ao Sistema FCT" (modelo de convite do Supabase) para quem tem login criado e ainda não
 * recebeu: todos, uma filial ou uma pessoa, até a quantidade escolhida. O Supabase limita e-mails por hora: no limite,
 * para e avisa (o resto continua pendente). Grava convite_enviado_em de quem recebeu.
 */
export async function enviarConvites(_prev: EstadoConvites, fd: FormData): Promise<EstadoConvites> {
  const sessao = await exigirAdmin();
  if (!sessao) return { erro: SEM_PERMISSAO };
  const admin = createAdminClient();
  if (!admin) return { erro: "Falta a variável SUPABASE_SERVICE_ROLE_KEY no servidor para mandar convites." };

  const filial = texto(fd, "filial");
  const id = texto(fd, "id");
  const quantidade = Number.parseInt(texto(fd, "quantidade") ?? "", 10);
  const pendentes = await convitesPendentes();
  const alvo = pendentes
    .filter((p) => (id ? p.id === id : !filial || filial === "todos" || (filial === "sem" ? !p.branchId : p.branchId === filial)))
    .slice(0, Number.isFinite(quantidade) && quantidade > 0 ? quantidade : undefined);
  if (!alvo.length) return { erro: "Ninguém pendente nessa escolha." };

  const destino = `${await origem()}/auth/confirm?next=/auth/atualizar-senha`;
  const inicio = Date.now();
  const enviados: string[] = [];
  const falhas: string[] = [];
  let parou: "limite" | "tempo" | null = null;
  const linkProprio = await smtpPronto(admin);
  if (linkProprio) {
    const env = await enviarLinksAcesso(admin, alvo, "convite", await origem(), sessao.id, PRAZO_CONVITES_MS);
    enviados.push(...env.enviados);
    falhas.push(...env.falhas);
    parou = env.parou;
  }
  for (const p of linkProprio ? [] : alvo) {
    if (Date.now() - inicio > PRAZO_CONVITES_MS) {
      parou = "tempo";
      break;
    }
    const { error } = await admin.auth.admin.inviteUserByEmail(p.email, { redirectTo: destino });
    if (error) {
      if (error.status === 429 || /rate limit|too many/i.test(error.message)) {
        parou = "limite";
        break;
      }
      falhas.push(`${p.nome} (${p.email}): ${error.message}`);
      continue;
    }
    enviados.push(p.id);
  }

  const supabase = await createClient();
  const agora = new Date().toISOString();
  for (let i = 0; i < enviados.length; i += 100) await supabase.from("profiles").update({ convite_enviado_em: agora }).in("id", enviados.slice(i, i + 100));
  if (enviados.length || falhas.length)
    await registrarAuditoria(supabase, {
      userId: sessao.id,
      acao: "convidar",
      entidade: "profiles",
      registroId: id ?? null,
      novo: { convites_enviados: enviados.length, falhas: falhas.length, filial: filial ?? null, parou },
    });
  revalidatePath("/configuracoes/usuarios");

  const faltam = pendentes.length - enviados.length;
  const motivo =
    parou === "limite"
      ? " Parei no limite de e-mails por hora do Supabase: espere um pouco e clique de novo (ou aumente o limite em Supabase → Authentication → Rate Limits)."
      : parou === "tempo"
        ? " Parei para não estourar o tempo da página: clique de novo para continuar."
        : "";
  const resumo = enviados.length === 1 ? "1 convite enviado." : `${enviados.length} convites enviados.`;
  return {
    ok: enviados.length ? `${resumo} Ainda sem convite: ${faltam}.${motivo}` : undefined,
    erro: enviados.length ? undefined : `Nenhum convite saiu.${motivo}`,
    falhas: falhas.length ? falhas : undefined,
  };
}

// ---------- redefinição de senha ----------

export async function enviarRedefinicaoSenha(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await exigirAdmin();
  if (!sessao) return { erro: SEM_PERMISSAO };
  const email = texto(fd, "email");
  if (!email) return { erro: "Este usuário está sem e-mail no cadastro." };
  const supabase = await createClient();
  const admin = createAdminClient();
  const p = await perfilPorEmail(admin ?? supabase, email);
  if (!p) return { erro: "Nada foi enviado: nenhum usuário com o acesso ativo tem esse e-mail." };
  if (admin && (await smtpPronto(admin))) {
    // link do portal que não expira (vale até a senha ser criada), pela caixa de e-mail do sistema
    const env = await enviarLinksAcesso(admin, [p], "recuperacao", await origem(), sessao.id);
    if (!env.enviados.length) return { erro: "O e-mail não saiu. Confira a caixa de envio em Administração → Integrações e tente de novo." };
  } else {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${await origem()}/auth/confirm?next=/auth/atualizar-senha`,
    });
    if (error) return { erro: "O e-mail não saiu. Espere alguns minutos e tente de novo." };
  }
  const registrou = await registrarAuditoria(supabase, { userId: sessao.id, acao: "senha", entidade: "profiles", registroId: p.id, novo: { acesso: "link para criar nova senha enviado por e-mail" } });
  return voltarParaLista("reset", registrou);
}

// ---------- excluir ----------

export type EstadoExclusao = { erro?: string };

/**
 * Exclui o usuário de vez (login e perfil). Lojas extras, gestor de loja, comitê de denúncias e pedidos de acesso
 * dele saem junto; o histórico (chamados, auditoria, lançamentos, justificativas) fica, sem o vínculo com a pessoa.
 * Não exclui a si mesmo nem o último administrador. Nome, e-mail e cargo ficam gravados na auditoria, só depois que a
 * exclusão deu certo.
 */
export async function excluirUsuario(id: string, _prev: EstadoExclusao, fd: FormData): Promise<EstadoExclusao> {
  const sessao = await exigirAdmin();
  if (!sessao) return { erro: SEM_PERMISSAO };
  if (!ehUuid(id)) return { erro: "Usuário inválido." };
  if (id === sessao.id) return { erro: "Você não pode excluir o seu próprio usuário." };
  const supabase = await createClient();
  const { data: alvo } = await supabase.from("profiles").select("id, nome, email, papel, admin_sistema, ativo").eq("id", id).maybeSingle();
  if (!alvo) return { erro: "Usuário não encontrado." };
  // confirmação digitando o e-mail (ou o nome, se não tiver e-mail): exclusão não tem volta
  const confirmacao = (texto(fd, "confirmacao") ?? "").toLowerCase();
  if (confirmacao !== (alvo.email || alvo.nome).trim().toLowerCase()) return { erro: "Digite o e-mail do usuário exatamente como aparece para confirmar." };
  if (alvo.papel === "admin" || alvo.admin_sistema) {
    let outros: number;
    try {
      outros = await contar(supabase.from("profiles").select("id", { count: "exact", head: true }).eq("ativo", true).or("papel.eq.admin,admin_sistema.eq.true").neq("id", id));
    } catch (e) {
      return { erro: `Não foi possível conferir se há outro administrador, e nada foi excluído: ${mensagemDoErro(e)}` };
    }
    if (!outros) return { erro: "Este é o último administrador ativo: cadastre outro antes de excluir." };
  }
  const admin = createAdminClient();
  if (!admin) return { erro: "Falta a variável SUPABASE_SERVICE_ROLE_KEY no servidor para excluir o login." };

  const registrou = await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "excluir",
    entidade: "profiles",
    registroId: id,
    anterior: { nome: alvo.nome, email: alvo.email, papel: alvo.papel, admin_sistema: alvo.admin_sistema, ativo: alvo.ativo },
  });
  if (!registrou) return { erro: "Nada foi excluído: não consegui gravar esta exclusão na auditoria, e sem o registro ela não acontece. Tente de novo em instantes." };
  const { error } = await admin.auth.admin.deleteUser(id);
  if (error) {
    // a resposta pode se perder no caminho com a exclusão já feita: só é falha se a pessoa continua no cadastro
    const { data: ficou, error: erroConferencia } = await supabase.from("profiles").select("id").eq("id", id).maybeSingle();
    if (ficou || erroConferencia) {
      await registrarAuditoria(supabase, { userId: sessao.id, acao: "excluir", entidade: "profiles", registroId: id, novo: { excluido: false } });
      return { erro: `Não consegui excluir: ${error.message}` };
    }
  }
  revalidatePath("/configuracoes/usuarios");
  redirect("/configuracoes/usuarios?excluido=1");
}

/** Administrador (e os cargos que valem como ele) não tem o subcargo Equipe de manutenção. */
function podeTerEquipeManutencao(papel: string) {
  return papel !== "admin" && !ehCargoAdmin(papel) && papel !== "manutencao" && papel !== "relogio";
}
