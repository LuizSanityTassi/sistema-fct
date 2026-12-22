"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { diferencas, registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { naoDeu } from "@/lib/chamados/erros";
import { dados } from "@/lib/data/consulta";
import { lerNumero } from "@/lib/validacao/numeros";
import { createClient } from "@/lib/supabase/server";
import { Constants } from "@/lib/supabase/types";
import { EVENTOS_MANUAIS, prefixoPatrimonio, proximoPatrimonio, STATUS_ATIVO_LABEL, TIPOS_ATIVO } from "@/lib/ti/rotulos";
import { ehData } from "@/lib/validacao/datas";

export type EstadoAtivo = { erro?: string; erros?: Record<string, string> };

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

/** Mexer no inventário: administrador e TI. */
const sessaoDaTi = () => sessaoPara("/ti/ativos", ["admin", "ti"]);

function atualizarTelas(id: string) {
  revalidatePath("/ti");
  revalidatePath("/ti/ativos");
  revalidatePath(`/ti/ativos/${id}`);
}

const CODIGOS_TIPO = TIPOS_ATIVO.map((t) => t.codigo) as [string, ...string[]];

const esquema = z.object({
  branch_id: z.uuid({ error: "Selecione a unidade." }),
  tipo: z.enum(CODIGOS_TIPO, { error: "Escolha o tipo." }),
  descricao: z.string({ error: "Informe marca/modelo." }).trim().min(2, "Mínimo de 2 caracteres.").max(120, "Máximo de 120 caracteres."),
  patrimonio: z.string().trim().max(40, "Máximo de 40 caracteres.").optional(),
  numero_serie: z.string().trim().max(80, "Máximo de 80 caracteres.").optional(),
  status: z.enum(Constants.public.Enums.it_asset_status, { error: "Situação inválida." }),
  responsavel_employee_id: z.uuid({ error: "Responsável inválido." }).optional(),
  data_aquisicao: z.iso.date({ error: "Data inválida." }).optional(),
  valor: z.preprocess(
    (v) => (v === undefined ? undefined : typeof v === "string" ? (lerNumero(v) ?? Number.NaN) : v),
    z.number({ error: "Valor inválido." }).min(0, "Não pode ser negativo.").max(10_000_000, "Valor muito alto.").optional(),
  ),
  fornecedor: z.string().trim().max(80, "Máximo de 80 caracteres.").optional(),
  observacoes: z.string().trim().max(1000, "Máximo de 1000 caracteres.").optional(),
  setor: z.string().trim().max(60, "Máximo de 60 caracteres.").optional(),
  hostname: z.string().trim().max(60, "Máximo de 60 caracteres.").optional(),
  ip: z.string().trim().max(45, "Máximo de 45 caracteres.").regex(/^[0-9a-fA-F.:/]+$/, "IP inválido (ex.: 192.168.0.10).").optional(),
  anydesk: z.string().trim().max(30, "Máximo de 30 caracteres.").optional(),
  garantia_ate: z.iso.date({ error: "Data inválida." }).optional(),
});

const CAMPOS = ["branch_id", "tipo", "descricao", "patrimonio", "numero_serie", "status", "responsavel_employee_id", "data_aquisicao", "valor", "fornecedor", "observacoes", "setor", "hostname", "ip", "anydesk", "garantia_ate"] as const;

/** Código patrimonial livre para a loja e o tipo (TI-F009-PC-003). Exceção se não der para ler a loja ou os códigos já usados. */
async function gerarPatrimonio(supabase: Awaited<ReturnType<typeof createClient>>, branchId: string, tipo: string) {
  const loja = await dados(supabase.from("branches").select("codigo").eq("id", branchId).maybeSingle());
  if (!loja) throw new Error("unidade não encontrada");
  const prefixo = prefixoPatrimonio(loja.codigo, tipo);
  const usados = await dados(supabase.from("it_assets").select("patrimonio").like("patrimonio", `${prefixo}%`));
  return proximoPatrimonio(prefixo, usados.map((u) => u.patrimonio));
}

const CHAVE_REPETIDA = "23505";
/** Quantos códigos tentar quando outro cadastro pega o mesmo número antes deste. */
const TENTATIVAS = 3;

export async function salvarAtivo(id: string | null, _prev: EstadoAtivo, fd: FormData): Promise<EstadoAtivo> {
  const sessao = await sessaoDaTi();
  if (!sessao) return { erro: SEM_PERMISSAO };

  const r = esquema.safeParse(Object.fromEntries(CAMPOS.map((c) => [c, texto(fd, c)])));
  if (!r.success) return { erro: "Confira os campos destacados.", erros: errosDoZod(r.error) };
  const d = r.data;
  const registro = {
    branch_id: d.branch_id,
    tipo: d.tipo,
    descricao: d.descricao,
    patrimonio: d.patrimonio ?? null,
    numero_serie: d.numero_serie ?? null,
    status: d.status,
    data_aquisicao: d.data_aquisicao ?? null,
    valor: d.valor ?? null,
    fornecedor: d.fornecedor ?? null,
    observacoes: d.observacoes ?? null,
    setor: d.setor ?? null,
    hostname: d.hostname ?? null,
    ip: d.ip ?? null,
    anydesk: d.anydesk ?? null,
    garantia_ate: d.garantia_ate ?? null,
  };
  // o responsável só é gravado quando a pessoa mexeu no campo. A lista da tela não traz quem está de férias ou desligado, e a TI
  // não vê funcionários: vazio, sem saber quem estava lá antes, não quer dizer "ninguém"
  const antes = fd.get("responsavel_anterior");
  const escolha = d.responsavel_employee_id ?? null;
  const mudouResponsavel = !id || (typeof antes === "string" ? (escolha ?? "") !== antes : escolha !== null);
  const gravar = { ...registro, ...(mudouResponsavel ? { responsavel_employee_id: escolha } : {}) };

  const supabase = await createClient();
  const { data: atual, error: erroLeitura } = id ? await supabase.from("it_assets").select("*").eq("id", id).maybeSingle() : { data: null, error: null };
  if (erroLeitura) return naoDeu("ler o equipamento", erroLeitura, "Não consegui abrir o equipamento agora. Tente de novo.");
  if (id && !atual) return { erro: "Equipamento não encontrado." };

  let destino: string | undefined;
  for (let tentativa = 1; !destino; tentativa++) {
    // patrimônio em branco: o sistema gera o código da etiqueta (TI-loja-tipo-número)
    if (!d.patrimonio) {
      try {
        gravar.patrimonio = await gerarPatrimonio(supabase, d.branch_id, d.tipo);
      } catch (e) {
        return naoDeu("gerar o patrimônio", e, "Não consegui gerar o código de patrimônio agora. Tente de novo ou digite o código.");
      }
    }
    const { data: feitos, error } = await (id ? supabase.from("it_assets").update(gravar).eq("id", id).select("id") : supabase.from("it_assets").insert(gravar).select("id"));
    if (error?.code === CHAVE_REPETIDA) {
      if (d.patrimonio) return { erro: "Confira os campos destacados.", erros: { patrimonio: "Já existe um equipamento com este patrimônio." } };
      if (tentativa < TENTATIVAS) continue;
      return { erro: "Não consegui um código de patrimônio livre. Tente de novo ou digite o código." };
    }
    if (error) return naoDeu("salvar o equipamento", error, "Não foi possível salvar o equipamento. Tente de novo.");
    if (!feitos.length) return { erro: SEM_PERMISSAO };
    destino = feitos[0].id;
  }
  if (atual) {
    const dif = diferencas(atual, gravar);
    await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "it_assets", registroId: destino, anterior: dif.anterior, novo: dif.novo });
  } else await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "it_assets", registroId: destino, novo: gravar });
  atualizarTelas(destino);
  redirect(`/ti/ativos/${destino}?salvo=1`);
}

/** Muda a situação do ativo (uso / estoque / manutenção / baixado). Só admin/TI. */
export async function alterarStatusAtivo(fd: FormData): Promise<EstadoEvento> {
  const sessao = await sessaoDaTi();
  if (!sessao) return { erro: SEM_PERMISSAO };
  const id = texto(fd, "id") ?? "";
  const parse = z.enum(Constants.public.Enums.it_asset_status).safeParse(fd.get("status"));
  if (!parse.success) return { erro: "Situação inválida." };
  const supabase = await createClient();
  const { data: atual, error: erroLeitura } = await supabase.from("it_assets").select("id, status, branch_id").eq("id", id).maybeSingle();
  if (erroLeitura) return naoDeu("ler o equipamento", erroLeitura, "Não consegui abrir o equipamento agora. Tente de novo.");
  if (!atual) return { erro: "Equipamento não encontrado." };
  const ok = `Situação: ${STATUS_ATIVO_LABEL[parse.data]}.`;
  if (atual.status === parse.data) return { ok };
  const { data: feitos, error } = await supabase.from("it_assets").update({ status: parse.data }).eq("id", id).select("id");
  if (error) return naoDeu("mudar a situação do equipamento", error, "Não foi possível mudar a situação. Tente de novo.");
  if (!feitos.length) return { erro: SEM_PERMISSAO };
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: parse.data === "baixado" ? "inativar" : "editar",
    entidade: "it_assets",
    registroId: id,
    anterior: { status: atual.status },
    novo: { status: parse.data },
  });
  atualizarTelas(id);
  return { ok };
}

export type EstadoEvento = { erro?: string; ok?: string };

/** Registro manual no histórico do equipamento (manutenção, troca de peça, anotação). */
export async function registrarEventoAtivo(assetId: string, _prev: EstadoEvento, fd: FormData): Promise<EstadoEvento> {
  const sessao = await sessaoDaTi();
  if (!sessao) return { erro: SEM_PERMISSAO };
  const tipo = EVENTOS_MANUAIS.find((t) => t === fd.get("tipo"));
  const descricao = (texto(fd, "descricao") ?? "").slice(0, 1000);
  const data = texto(fd, "data");
  if (!tipo) return { erro: "Escolha o tipo." };
  if (descricao.length < 2) return { erro: "Descreva o que foi feito." };
  if (data && !ehData(data)) return { erro: "Data inválida." };
  const supabase = await createClient();
  const { error } = await supabase.from("it_asset_eventos").insert({ asset_id: assetId, tipo, descricao, autor_nome: sessao.nome, ...(data ? { data } : {}) });
  if (error) return naoDeu("registrar no histórico do equipamento", error, "Não foi possível registrar. Tente de novo.");
  revalidatePath(`/ti/ativos/${assetId}`);
  return { ok: "Registrado no histórico." };
}
