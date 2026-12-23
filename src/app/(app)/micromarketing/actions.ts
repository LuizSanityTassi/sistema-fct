"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { receberArquivo } from "@/lib/arquivos/receber";
import { erroDoArquivo } from "@/lib/arquivos/regras";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara, type Sessao } from "@/lib/auth/session";
import { contar, dados, emLotes, lerTudo, mensagemDoErro } from "@/lib/data/consulta";
import { lojasPermitidas, type LojaPermitida } from "@/lib/data/micromarketing";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { chaveGoogleMapsServico } from "@/lib/integracoes/segredos";
import { acharEndereco, BUSCAS_EMPRESAS, buscarEmpresasPerto } from "@/lib/micromarketing/google";
import { distanciaM, ehEtapa, ehResultado, ETAPAS, etapaDepoisDaVisita, FOTO_VISITA, normalizarCnpj, type Etapa } from "@/lib/micromarketing/regras";
import type { AppRole } from "@/lib/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/types";
import { ehData, ehPrimeiroDiaDoMes } from "@/lib/validacao/datas";

export type EstadoMkt = { erro?: string; ok?: string; avisos?: string[]; erros?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKET = "micromarketing";
const PAPEIS: readonly AppRole[] = ["admin", "marketing", "coordenador", "gerente"];
const texto = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const numero = (fd: FormData, k: string) => {
  const v = String(fd.get(k) ?? "").trim();
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const nomeChave = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/gi, "").toUpperCase();
const revalidar = (loja: string, empresa?: string) => {
  revalidatePath("/micromarketing");
  revalidatePath(`/micromarketing/${loja}`);
  if (empresa) revalidatePath(`/micromarketing/empresa/${empresa}`);
};

const quemTrabalha = (papeis = PAPEIS) => sessaoPara("/micromarketing", papeis);

type Lido<T> = { erro: null; v: T } | { erro: string; v?: undefined };

/** Leitura de que a gravação depende. Falha do banco não pode virar "não encontrada" nem "ainda não marcada". */
async function ler<T>(oque: string, consulta: () => PromiseLike<T>): Promise<Lido<T>> {
  try {
    return { erro: null, v: await consulta() };
  } catch (e) {
    console.error(`[micromarketing] ${oque}:`, mensagemDoErro(e));
    return { erro: `Não consegui consultar ${oque} agora. Nada foi gravado: tente de novo em instantes.` };
  }
}

type Conferido = { sessao: Sessao; loja: LojaPermitida; erro: null } | { sessao: null; loja: null; erro: string };
const negar = (erro: string): Conferido => ({ sessao: null, loja: null, erro });

/** Quem está logado e se pode trabalhar nessa loja (o banco confere de novo em cada gravação). */
async function conferir(branchId: string, papeis = PAPEIS): Promise<Conferido> {
  const sessao = await quemTrabalha(papeis);
  if (!sessao) return negar(SEM_PERMISSAO);
  if (!UUID.test(branchId)) return negar("Loja inválida.");
  const lojas = await ler("as suas lojas", lojasPermitidas);
  if (lojas.erro !== null) return negar(lojas.erro);
  const loja = lojas.v.find((l) => l.id === branchId);
  return loja ? { sessao, loja, erro: null } : negar("Você não trabalha nessa loja.");
}

/** A chave do Google, ou por que não dá para usar: ninguém cadastrou ou a leitura falhou agora. */
async function chaveDoGoogle(): Promise<string | { erro: string }> {
  const admin = createAdminClient();
  try {
    return (admin && (await chaveGoogleMapsServico(admin))) || { erro: "Falta a chave do Google em Configurações → Integrações." };
  } catch (e) {
    return { erro: `${mensagemDoErro(e)}. Tente de novo em instantes.` };
  }
}

/** Recalcula a distância das empresas até a loja (depois de marcar a loja no mapa). Devolve o aviso do que ficou com a distância antiga. */
async function recalcularDistancias(supabase: Awaited<ReturnType<typeof createClient>>, branchId: string, centro: { lat: number; lng: number }): Promise<string[]> {
  let faltaram = 0;
  try {
    const lista = await lerTudo((de, ate) => supabase.from("mkt_empresas").select("id, lat, lng").eq("branch_id", branchId).not("lat", "is", null).not("lng", "is", null).order("id").range(de, ate));
    for (const lote of emLotes(lista, 20)) {
      const respostas = await Promise.all(lote.map((e) => supabase.from("mkt_empresas").update({ distancia_m: distanciaM(centro, { lat: e.lat!, lng: e.lng! }) }).eq("id", e.id)));
      for (const { error } of respostas) {
        if (!error) continue;
        if (!faltaram++) console.error("[micromarketing] distância da empresa:", error.message);
      }
    }
  } catch (e) {
    console.error("[micromarketing] distâncias das empresas:", mensagemDoErro(e));
    return ["As distâncias das empresas continuam as de antes: não consegui ler a lista agora. Marque a loja de novo para refazer."];
  }
  return faltaram ? [`${faltaram === 1 ? "1 empresa continua" : `${faltaram} empresas continuam`} com a distância de antes. Marque a loja de novo para refazer.`] : [];
}

/** Marca a loja no mapa: o GPS de quem está nela ou o endereço achado no Google. E o raio da busca. */
export async function salvarLocalLoja(_prev: EstadoMkt, fd: FormData): Promise<EstadoMkt> {
  const branchId = texto(fd, "branch_id", 40);
  const { sessao, loja, erro } = await conferir(branchId);
  if (!sessao) return { erro };
  const raio = Number(texto(fd, "raio_m", 6)) || 1000;
  if (raio < 200 || raio > 5000) return { erro: "Raio de 200 m a 5 km." };
  const modo = texto(fd, "modo", 10);
  let lat: number | null = null;
  let lng: number | null = null;
  let aviso = "";
  if (modo === "gps") {
    lat = numero(fd, "lat");
    lng = numero(fd, "lng");
    const precisao = numero(fd, "precisao");
    if (lat === null || lng === null) return { erro: "Não veio a localização do celular. Libere a localização para o portal e tente de novo." };
    if (precisao !== null && precisao > 150) aviso = ` A precisão do GPS estava em ${Math.round(precisao)} m: se der, marque de novo perto da porta da loja.`;
  } else if (modo === "endereco") {
    const chave = await chaveDoGoogle();
    if (typeof chave !== "string") return { erro: `${chave.erro} Use a localização do celular, estando na loja.` };
    const endereco = [loja.endereco, loja.cidade, loja.estado].filter(Boolean).join(", ");
    if (!loja.endereco) return { erro: "A loja está sem endereço no cadastro de filiais. Use a localização do celular, estando na loja." };
    try {
      const r = await acharEndereco(chave, endereco);
      if (!r) return { erro: `O Google não achou "${endereco}".` };
      lat = r.lat;
      lng = r.lng;
      aviso = ` O Google achou: ${r.endereco}.`;
    } catch (e) {
      return { erro: `O Google recusou: ${e instanceof Error ? e.message : String(e)}` };
    }
  } else if (modo !== "raio") return { erro: "Escolha como marcar a loja." };

  const supabase = await createClient();
  if (modo === "raio") {
    const { data: salva, error } = await supabase.from("mkt_lojas").update({ raio_m: raio, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() }).eq("branch_id", branchId).select("branch_id");
    if (error) return { erro: `Não consegui salvar: ${error.message}` };
    if (!salva.length) return { erro: "Marque a loja no mapa primeiro: o raio fica guardado junto com o local dela." };
    revalidar(branchId);
    return { ok: `Raio de ${raio} m salvo.` };
  }
  const linha = { branch_id: branchId, lat: lat!, lng: lng!, raio_m: raio, origem: modo, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() };
  const { error } = await supabase.from("mkt_lojas").upsert(linha, { onConflict: "branch_id" });
  if (error) return { erro: `Não consegui salvar: ${error.message}` };
  const avisos = await recalcularDistancias(supabase, branchId, { lat: lat!, lng: lng! });
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "mkt_lojas", registroId: branchId, novo: { origem: modo, raio_m: raio } });
  revalidar(branchId);
  return { ok: `Loja marcada no mapa.${aviso}`, avisos };
}

/** Procura no Google as empresas no raio da loja e cadastra as que ainda não estão (nada em dobro). */
export async function buscarEmpresasGoogle(_prev: EstadoMkt, fd: FormData): Promise<EstadoMkt> {
  const branchId = texto(fd, "branch_id", 40);
  const { sessao, erro } = await conferir(branchId);
  if (!sessao) return { erro };
  const termos = fd.getAll("termos").map(String).filter((t) => (BUSCAS_EMPRESAS as readonly string[]).includes(t));
  if (!termos.length) return { erro: "Marque o que procurar." };
  const supabase = await createClient();
  const { v: local, erro: naoLiLocal } = await ler("o local da loja", () => dados(supabase.from("mkt_lojas").select("lat, lng, raio_m").eq("branch_id", branchId).maybeSingle()));
  if (naoLiLocal !== null) return { erro: naoLiLocal };
  if (!local) return { erro: "Marque a loja no mapa primeiro." };
  const chave = await chaveDoGoogle();
  if (typeof chave !== "string") return chave;

  const r = await buscarEmpresasPerto(chave, { lat: local.lat, lng: local.lng }, local.raio_m, termos);
  if (!r.lugares.length && r.erros.length) return { erro: `O Google recusou: ${r.erros[0]}` };
  // sem a lista completa do que já existe, a busca cadastraria tudo de novo
  let existentes: { google_place_id: string | null; nome: string }[];
  try {
    existentes = await lerTudo((inicio, fim) => supabase.from("mkt_empresas").select("google_place_id, nome").eq("branch_id", branchId).order("id").range(inicio, fim));
  } catch (e) {
    return { erro: `O Google respondeu, mas não consegui conferir o que já está cadastrado: ${mensagemDoErro(e)}. Nada foi gravado.` };
  }
  const jaGoogle = new Set(existentes.map((e) => e.google_place_id).filter(Boolean));
  const jaNome = new Set(existentes.map((e) => nomeChave(e.nome)));
  const novas = r.lugares.filter((l) => !jaGoogle.has(l.id) && !jaNome.has(nomeChave(l.nome)));
  const repetidas = r.lugares.length - novas.length;
  if (novas.length) {
    const { error } = await supabase.from("mkt_empresas").insert(
      novas.map((l) => ({
        branch_id: branchId,
        nome: l.nome.slice(0, 200),
        segmento: l.segmento.slice(0, 120),
        endereco: l.endereco.slice(0, 300),
        telefone: l.telefone.slice(0, 40),
        site: l.site.slice(0, 300),
        lat: l.lat,
        lng: l.lng,
        distancia_m: l.distanciaM,
        origem: "google",
        google_place_id: l.id,
        criado_por: sessao.id,
      })),
    );
    if (error) return { erro: `Não consegui gravar as empresas: ${error.message}` };
  }
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "importar", entidade: "mkt_empresas", registroId: branchId, novo: { google: { termos, achadas: r.lugares.length, novas: novas.length, consultas: r.consultas } } });
  revalidar(branchId);
  return {
    ok: `${r.lugares.length} empresa(s) no raio de ${local.raio_m} m: ${novas.length} nova(s) cadastrada(s)${repetidas ? `, ${repetidas} já estava(m) na lista` : ""}. ${r.consultas} consulta(s) ao Google.`,
    avisos: r.erros.slice(0, 5),
  };
}

/** Cadastra ou altera uma empresa. Mesmo CNPJ ou mesmo nome na mesma loja não entra de novo. */
export async function salvarEmpresa(_prev: EstadoMkt, fd: FormData): Promise<EstadoMkt> {
  const branchId = texto(fd, "branch_id", 40);
  const { sessao, erro } = await conferir(branchId);
  if (!sessao) return { erro };
  const id = texto(fd, "id", 40);
  if (id && !UUID.test(id)) return { erro: "Empresa inválida." };
  const erros: Record<string, string> = {};
  const nome = texto(fd, "nome", 200);
  if (!nome) erros.nome = "Informe o nome.";
  const cnpjTxt = texto(fd, "cnpj", 30);
  const cnpj = cnpjTxt ? normalizarCnpj(cnpjTxt) : null;
  if (cnpjTxt && !cnpj) erros.cnpj = "CNPJ com 14 números.";
  const funcTxt = texto(fd, "funcionarios", 8);
  const funcionarios = funcTxt ? Number(funcTxt) : null;
  if (funcionarios !== null && (!Number.isInteger(funcionarios) || funcionarios < 0)) erros.funcionarios = "Número inválido.";
  const email = texto(fd, "contato_email", 120);
  if (email && !/^\S+@\S+\.\S+$/.test(email)) erros.contato_email = "E-mail inválido.";
  const etapaTxt = texto(fd, "etapa", 20);
  if (etapaTxt && !ehEtapa(etapaTxt)) erros.etapa = "Etapa inválida.";
  if (Object.keys(erros).length) return { erro: "Confira os campos marcados.", erros };

  const supabase = await createClient();
  // sem a lista inteira, a mesma empresa entraria duas vezes
  const outras = await ler("as empresas já cadastradas", () => lerTudo((de, ate) => supabase.from("mkt_empresas").select("id, nome, cnpj").eq("branch_id", branchId).order("id").range(de, ate)));
  if (outras.erro !== null) return { erro: outras.erro };
  const igual = outras.v.find((o) => o.id !== id && ((cnpj && o.cnpj === cnpj) || nomeChave(o.nome) === nomeChave(nome)));
  if (igual) return { erro: `Já existe "${igual.nome}" nesta loja${cnpj && igual.cnpj === cnpj ? " com esse CNPJ" : ""}. Abra a que já está.` };

  const lat = numero(fd, "lat");
  const lng = numero(fd, "lng");
  const linha = {
    nome,
    cnpj,
    segmento: texto(fd, "segmento", 120),
    endereco: texto(fd, "endereco", 300),
    telefone: texto(fd, "telefone", 40),
    site: texto(fd, "site", 300),
    funcionarios,
    contato_nome: texto(fd, "contato_nome", 120),
    contato_cargo: texto(fd, "contato_cargo", 80),
    contato_telefone: texto(fd, "contato_telefone", 40),
    contato_email: email,
    observacao: texto(fd, "observacao", 1000),
  };
  let posicao: { lat?: number; lng?: number; distancia_m?: number | null } = {};
  if (lat !== null && lng !== null) {
    const local = await ler("o local da loja", () => dados(supabase.from("mkt_lojas").select("lat, lng").eq("branch_id", branchId).maybeSingle()));
    if (local.erro !== null) return { erro: local.erro };
    posicao = { lat, lng, distancia_m: local.v ? distanciaM(local.v, { lat, lng }) : null };
  }

  if (id) {
    const { v: antes, erro: naoLiEmpresa } = await ler("a empresa", () => dados(supabase.from("mkt_empresas").select("*").eq("id", id).maybeSingle()));
    if (naoLiEmpresa !== null) return { erro: naoLiEmpresa };
    if (!antes || antes.branch_id !== branchId) return { erro: "Empresa não encontrada." };
    const etapa = (etapaTxt || antes.etapa) as Etapa;
    const mudouEtapa = etapa !== antes.etapa;
    const upd = {
      ...linha,
      ...posicao,
      etapa,
      ...(mudouEtapa ? { etapa_em: new Date().toISOString(), convenio_em: etapa === "convenio" ? (antes.convenio_em ?? hojeNoBrasil()) : null } : {}),
      atualizado_em: new Date().toISOString(),
    };
    const { data: salva, error } = await supabase.from("mkt_empresas").update(upd).eq("id", id).select("id");
    if (error) return { erro: error.code === "23505" ? "Já existe empresa com esse CNPJ nesta loja." : `Não consegui salvar: ${error.message}` };
    if (!salva.length) return { erro: "Essa empresa já não está na lista. Atualize a página." };
    await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "mkt_empresas", registroId: id, anterior: antes, novo: upd });
    revalidar(branchId, id);
    return { ok: "Empresa salva." };
  }
  const { data: nova, error } = await supabase.from("mkt_empresas").insert({ ...linha, ...posicao, branch_id: branchId, origem: "manual", criado_por: sessao.id }).select("id").single();
  if (error || !nova) return { erro: error?.code === "23505" ? "Já existe empresa com esse CNPJ nesta loja." : `Não consegui cadastrar: ${error?.message ?? "erro"}` };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "mkt_empresas", registroId: nova.id, novo: linha });
  revalidar(branchId);
  redirect(`/micromarketing/empresa/${nova.id}`);
}

/** Registra uma visita: resultado, contato, foto e o GPS na hora. A empresa anda no funil. */
export async function registrarVisita(_prev: EstadoMkt, fd: FormData): Promise<EstadoMkt> {
  if (!(await quemTrabalha())) return { erro: SEM_PERMISSAO };
  const empresaId = texto(fd, "empresa_id", 40);
  if (!UUID.test(empresaId)) return { erro: "Empresa inválida." };
  const supabase = await createClient();
  const { v: empresa, erro: naoLiEmpresa } = await ler("a empresa", () => dados(supabase.from("mkt_empresas").select("*").eq("id", empresaId).maybeSingle()));
  if (naoLiEmpresa !== null) return { erro: naoLiEmpresa };
  if (!empresa) return { erro: "Empresa não encontrada." };
  const { sessao, erro } = await conferir(empresa.branch_id);
  if (!sessao) return { erro };

  const hoje = hojeNoBrasil();
  const erros: Record<string, string> = {};
  const data = texto(fd, "data", 10) || hoje;
  if (!ehData(data) || data > hoje) erros.data = "Data até hoje.";
  const resultado = texto(fd, "resultado", 20);
  if (!ehResultado(resultado)) erros.resultado = "Escolha como foi.";
  const proximo = texto(fd, "proximo_contato", 10);
  if (proximo && (!ehData(proximo) || proximo < hoje)) erros.proximo_contato = "Data de hoje em diante.";
  const { arquivo, erro: semFoto, descartar } = await receberArquivo(fd, "foto");
  const erroFoto = semFoto ?? (arquivo && erroDoArquivo(arquivo, FOTO_VISITA));
  if (erroFoto) erros.foto = erroFoto;
  if (Object.keys(erros).length) return { erro: "Confira os campos marcados.", erros };
  if (!ehResultado(resultado)) return { erro: "Escolha como foi." };

  // a mesma visita (empresa, dia, resultado) não entra duas vezes
  const repetida = await ler("as visitas já lançadas", () => dados(supabase.from("mkt_visitas").select("id").eq("empresa_id", empresaId).eq("data", data).eq("resultado", resultado).limit(1)));
  if (repetida.erro !== null) return { erro: repetida.erro };
  if (repetida.v.length) return { erro: "Essa visita (mesmo dia e mesmo resultado) já está lançada." };

  let fotoPath: string | null = null;
  if (arquivo) {
    const ext = arquivo.type === "image/png" ? "png" : arquivo.type === "image/webp" ? "webp" : "jpg";
    fotoPath = `${empresa.branch_id}/${empresaId}/${randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(fotoPath, arquivo, { contentType: arquivo.type, upsert: false });
    if (error) return { erro: `Não consegui guardar a foto: ${error.message}` };
  }
  const lat = numero(fd, "lat");
  const lng = numero(fd, "lng");
  const precisao = numero(fd, "precisao");
  const temGps = lat !== null && lng !== null;
  const temPosEmpresa = empresa.lat !== null && empresa.lng !== null;
  const linha = {
    empresa_id: empresaId,
    branch_id: empresa.branch_id,
    data,
    resultado,
    falou_com: texto(fd, "falou_com", 120),
    telefone: texto(fd, "telefone", 40),
    observacao: texto(fd, "observacao", 1000),
    proximo_contato: proximo || null,
    foto_path: fotoPath,
    lat: temGps ? lat : null,
    lng: temGps ? lng : null,
    precisao_m: precisao === null ? null : Math.round(precisao),
    distancia_m: temGps && temPosEmpresa ? distanciaM({ lat: lat!, lng: lng! }, { lat: empresa.lat!, lng: empresa.lng! }) : null,
    user_id: sessao.id,
    user_nome: sessao.nome,
  };
  const { data: visita, error } = await supabase.from("mkt_visitas").insert(linha).select("id").single();
  if (error || !visita) {
    if (fotoPath) await tirarFoto(supabase, fotoPath);
    return { erro: `Não consegui lançar a visita: ${error?.message ?? "erro"}` };
  }
  await descartar();

  // a empresa anda no funil; sem posição, fica com o GPS da visita (se o GPS estava bom); contato vazio é preenchido
  const avisos: string[] = [];
  const etapa = etapaDepoisDaVisita(empresa.etapa as Etapa, resultado);
  const mudouEtapa = etapa !== empresa.etapa;
  const upd: Database["public"]["Tables"]["mkt_empresas"]["Update"] = { atualizado_em: new Date().toISOString() };
  if (mudouEtapa) {
    upd.etapa = etapa;
    upd.etapa_em = new Date().toISOString();
    upd.convenio_em = etapa === "convenio" ? data : null;
  }
  if (!temPosEmpresa && temGps && (precisao ?? 999) <= 100) {
    upd.lat = lat;
    upd.lng = lng;
    const { v: local, erro: naoLiLocal } = await ler("o local da loja", () => dados(supabase.from("mkt_lojas").select("lat, lng").eq("branch_id", empresa.branch_id).maybeSingle()));
    if (local) upd.distancia_m = distanciaM(local, { lat: lat!, lng: lng! });
    if (naoLiLocal !== null) avisos.push("A empresa ficou com a posição desta visita, mas sem a distância até a loja: não consegui ler o local da loja agora.");
  }
  if (!empresa.contato_nome && linha.falou_com) upd.contato_nome = linha.falou_com;
  if (!empresa.contato_telefone && linha.telefone) upd.contato_telefone = linha.telefone;
  const { data: andou, error: eEmpresa } = await supabase.from("mkt_empresas").update(upd).eq("id", empresaId).select("id");
  const parada = !!eEmpresa || !andou.length;
  if (parada) {
    console.error("[micromarketing] empresa depois da visita:", eEmpresa?.message ?? "nenhuma linha mudou");
    if (mudouEtapa) avisos.push(`A visita entrou, mas a empresa continua em “${ehEtapa(empresa.etapa) ? ETAPAS[empresa.etapa].rotulo : empresa.etapa}”. Mude a etapa para “${ETAPAS[etapa].rotulo}” em “Dados da empresa”.`);
    else if (Object.keys(upd).length > 1) avisos.push("A visita entrou, mas o contato e a posição da empresa não foram atualizados.");
  }
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "mkt_visitas", registroId: visita.id, novo: { ...linha, etapa: parada ? empresa.etapa : etapa } });
  revalidar(empresa.branch_id, empresaId);
  return { ok: !parada && mudouEtapa && etapa === "convenio" ? "Visita lançada. Convênio fechado!" : "Visita lançada.", avisos };
}

/** Tira a foto do arquivo. Se não der, ela fica sem uso: o caminho vai para o log. */
async function tirarFoto(supabase: Awaited<ReturnType<typeof createClient>>, caminho: string) {
  const { error } = await supabase.storage.from(BUCKET).remove([caminho]);
  if (error) console.error(`[micromarketing] a foto ${caminho} ficou guardada:`, error.message);
}

/** Apaga uma visita lançada errado (e a foto). A etapa da empresa não volta sozinha: ajuste em "Dados da empresa". */
export async function apagarVisita(fd: FormData): Promise<EstadoMkt> {
  if (!(await quemTrabalha())) return { erro: SEM_PERMISSAO };
  const id = texto(fd, "id", 40);
  if (!UUID.test(id)) return { erro: "Visita inválida." };
  const supabase = await createClient();
  const { v: antes, erro: naoLi } = await ler("a visita", () => dados(supabase.from("mkt_visitas").select("*").eq("id", id).maybeSingle()));
  if (naoLi !== null) return { erro: naoLi };
  if (!antes) return { erro: "Essa visita já não está na lista. Atualize a página." };
  const { sessao, erro } = await conferir(antes.branch_id);
  if (!sessao) return { erro };
  const { error } = await supabase.from("mkt_visitas").delete().eq("id", id);
  if (error) return { erro: "Não foi possível apagar a visita. Tente de novo." };
  if (antes.foto_path) await tirarFoto(supabase, antes.foto_path);
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "excluir", entidade: "mkt_visitas", registroId: id, anterior: antes });
  revalidar(antes.branch_id, antes.empresa_id);
  return { ok: "Visita apagada." };
}

/** Apaga uma empresa cadastrada errado: só sem visitas (com visita, mude a etapa para "sem interesse"). */
export async function apagarEmpresa(fd: FormData): Promise<EstadoMkt> {
  if (!(await quemTrabalha())) return { erro: SEM_PERMISSAO };
  const id = texto(fd, "id", 40);
  if (!UUID.test(id)) return { erro: "Empresa inválida." };
  const supabase = await createClient();
  const { v: antes, erro: naoLi } = await ler("a empresa", () => dados(supabase.from("mkt_empresas").select("*").eq("id", id).maybeSingle()));
  if (naoLi !== null) return { erro: naoLi };
  if (!antes) return { erro: "Essa empresa já não está na lista. Atualize a página." };
  const { sessao, erro } = await conferir(antes.branch_id);
  if (!sessao) return { erro };
  // as visitas saem junto com a empresa: sem saber quantas são, não apaga
  const visitas = await ler("as visitas dessa empresa", () => contar(supabase.from("mkt_visitas").select("id", { count: "exact", head: true }).eq("empresa_id", id)));
  if (visitas.erro !== null) return { erro: visitas.erro };
  if (visitas.v) return { erro: "Essa empresa tem visita lançada e não pode ser apagada. Mude a etapa para “Sem interesse”." };
  const { error } = await supabase.from("mkt_empresas").delete().eq("id", id);
  if (error) return { erro: "Não foi possível apagar a empresa. Tente de novo." };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "excluir", entidade: "mkt_empresas", registroId: id, anterior: antes });
  revalidar(antes.branch_id);
  redirect(`/micromarketing/${antes.branch_id}`);
}

/** Meta do mês da loja: visitas e convênios (administrador, marketing e coordenador; o banco confere). */
export async function salvarMeta(_prev: EstadoMkt, fd: FormData): Promise<EstadoMkt> {
  const branchId = texto(fd, "branch_id", 40);
  const { sessao, erro } = await conferir(branchId, ["admin", "marketing", "coordenador"]);
  if (!sessao) return { erro };
  const mes = texto(fd, "mes", 10);
  if (!ehPrimeiroDiaDoMes(mes)) return { erro: "Mês inválido." };
  const visitas = Number(texto(fd, "visitas", 6) || 0);
  const convenios = Number(texto(fd, "convenios", 6) || 0);
  if (!Number.isInteger(visitas) || visitas < 0 || visitas > 10000 || !Number.isInteger(convenios) || convenios < 0 || convenios > 1000) return { erro: "Números inválidos." };
  const supabase = await createClient();
  const linha = { mes, branch_id: branchId, visitas, convenios, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() };
  const { error } = await supabase.from("mkt_metas").upsert(linha, { onConflict: "mes,branch_id" });
  if (error) return { erro: `Não consegui salvar a meta: ${error.message}` };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "mkt_metas", registroId: branchId, novo: linha });
  revalidar(branchId);
  return { ok: "Meta salva." };
}
