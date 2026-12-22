"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ResultadoAcao } from "@/components/layout/confirmar-acao";
import { diferencas, registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO } from "@/lib/auth/session";
import { emLotes, lerTudo, mensagemDoErro } from "@/lib/data/consulta";
import { pluralizar } from "@/lib/formatos";
import { sessaoDoRh } from "@/lib/rh/acesso";
import { nomeSeguro } from "@/lib/rh/arquivos";
import { calcularFolha } from "@/lib/rh/calculo-folha";
import { competenciaValida } from "@/lib/rh/competencia";
import { apagarDocumento, guardarDocumento, lerDocumento, SEM_CONFIRMACAO } from "@/lib/rh/guardar-arquivo";
import { createClient } from "@/lib/supabase/server";
import type { Atualizar } from "@/lib/tipos";
import { lerNumero } from "@/lib/validacao/numeros";

export type EstadoFolha = {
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

/** Número vindo de texto ("1.234,56"); vazio vira 0. */
const numero = (max: number, mensagem = "Número inválido.") =>
  z.preprocess(
    (v) => (v === undefined ? 0 : typeof v === "string" ? (lerNumero(v) ?? Number.NaN) : v),
    z.number({ error: mensagem }).min(0, "Não pode ser negativo.").max(max, `Máximo: ${max}.`),
  );

const MES_INVALIDO = "Escolha o mês da folha.";

// ---------- gerar folha da competência ----------

/** Cria os registros (rascunho) de todos os funcionários em atividade que ainda não têm folha na competência. */
export async function gerarFolha(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoDoRh("/rh/folha");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const competencia = texto(fd, "competencia");
  if (!competenciaValida(competencia)) return { erro: MES_INVALIDO };

  const supabase = await createClient();
  const lidos = await Promise.all([
    lerTudo((de, ate) => supabase.from("employees").select("id, horas_mes, num_dependentes, tipo_contrato").neq("status", "desligado").order("id").range(de, ate)),
    lerTudo((de, ate) => supabase.from("payroll_records").select("employee_id").eq("competencia", competencia).order("employee_id").range(de, ate)),
    lerTudo((de, ate) => supabase.from("employee_current_salary").select("employee_id, salario").order("employee_id").range(de, ate)),
  ]).catch((e) => void console.error("[rh/folha] gerar, leitura:", mensagemDoErro(e)));
  if (!lidos) return { erro: "Não foi possível ler os funcionários e os salários agora. Nenhum registro foi criado. Tente de novo." };
  const [ativos, existentes, salarios] = lidos;
  const jaTem = new Set(existentes.map((x) => x.employee_id));
  const salarioDe = new Map(salarios.map((s) => [s.employee_id ?? "", Number(s.salario ?? 0)]));

  const novos = [];
  let semSalario = 0;
  for (const e of ativos) {
    if (jaTem.has(e.id)) continue;
    const base = salarioDe.get(e.id);
    if (base === undefined || base <= 0) {
      semSalario += 1;
      continue;
    }
    const r = calcularFolha({
      salarioBase: base,
      horasMes: e.horas_mes,
      qtdExtras50: 0,
      qtdExtras100: 0,
      adicionais: 0,
      beneficios: 0,
      outrosDescontos: 0,
      dependentes: e.num_dependentes ?? 0,
      aprendiz: e.tipo_contrato === "aprendiz",
    });
    novos.push({
      employee_id: e.id,
      competencia,
      salario_base: base,
      horas_extras: r.horasExtras,
      adicionais: 0,
      beneficios: 0,
      descontos: r.descontos,
      valor_liquido: r.liquido,
      inss: r.inss,
      irrf: r.irrf,
      fgts: r.fgts,
      outros_descontos: 0,
      status: "rascunho" as const,
    });
  }

  let criados = 0;
  let parou = false;
  for (const parte of emLotes(novos, 200)) {
    // quem ganhou registro enquanto a tela estava aberta fica como está
    const { data, error } = await supabase.from("payroll_records").upsert(parte, { onConflict: "employee_id,competencia", ignoreDuplicates: true }).select("id");
    if (error) {
      console.error("[rh/folha] gerar, gravação:", mensagemDoErro(error));
      parou = true;
      break;
    }
    criados += data.length;
  }
  if (criados > 0) {
    await registrarAuditoria(supabase, {
      userId: sessao.id,
      acao: "criar",
      entidade: "payroll_records",
      novo: { competencia, registros: criados, sem_salario: semSalario },
    });
  }
  revalidatePath("/rh/folha");
  if (parou) return { erro: criados ? `A folha ficou pela metade: ${criados} de ${novos.length} registros foram criados. Gere de novo para completar.` : "Não foi possível criar os registros da folha. Tente de novo." };
  const fora = semSalario ? ` ${pluralizar(semSalario, "funcionário ficou", "funcionários ficaram")} de fora por não ter salário cadastrado.` : "";
  return { ok: criados ? `Folha gerada para ${pluralizar(criados, "funcionário", "funcionários")}.${fora}` : `Nenhum registro novo.${fora}` };
}

// ---------- editar um registro ----------

const esquemaRegistro = z.object({
  qtd_horas_extras_50: numero(400, "Horas inválidas."),
  qtd_horas_extras_100: numero(400, "Horas inválidas."),
  adicionais: numero(1_000_000),
  beneficios: numero(1_000_000),
  outros_descontos: numero(1_000_000),
  observacoes: z.string().trim().max(500, "Máximo de 500 caracteres.").optional(),
});

export async function salvarRegistroFolha(id: string, _prev: EstadoFolha, fd: FormData): Promise<EstadoFolha> {
  const sessao = await sessaoDoRh("/rh/folha");
  if (!sessao) return { erro: SEM_PERMISSAO };

  const r = esquemaRegistro.safeParse({
    qtd_horas_extras_50: texto(fd, "qtd_horas_extras_50"),
    qtd_horas_extras_100: texto(fd, "qtd_horas_extras_100"),
    adicionais: texto(fd, "adicionais"),
    beneficios: texto(fd, "beneficios"),
    outros_descontos: texto(fd, "outros_descontos"),
    observacoes: texto(fd, "observacoes"),
  });
  if (!r.success) return { erro: "Confira os campos destacados.", erros: errosDoZod(r.error) };

  const supabase = await createClient();
  const { data: registro, error: erroLeitura } = await supabase
    .from("payroll_records")
    .select("*, employees!inner(horas_mes, num_dependentes, tipo_contrato)")
    .eq("id", id)
    .maybeSingle();
  if (erroLeitura) {
    console.error("[rh/folha] ler o registro:", mensagemDoErro(erroLeitura));
    return { erro: "Não foi possível abrir o registro agora. Nada foi alterado. Tente de novo." };
  }
  if (!registro) return { erro: "Registro não encontrado." };
  if (registro.status !== "rascunho") return { erro: "Competência fechada. Reabra a competência para editar." };

  const calc = calcularFolha({
    salarioBase: Number(registro.salario_base),
    horasMes: registro.employees.horas_mes,
    qtdExtras50: r.data.qtd_horas_extras_50,
    qtdExtras100: r.data.qtd_horas_extras_100,
    adicionais: r.data.adicionais,
    beneficios: r.data.beneficios,
    outrosDescontos: r.data.outros_descontos,
    dependentes: registro.employees.num_dependentes ?? 0,
    aprendiz: registro.employees.tipo_contrato === "aprendiz",
  });
  const patch = {
    qtd_horas_extras_50: r.data.qtd_horas_extras_50,
    qtd_horas_extras_100: r.data.qtd_horas_extras_100,
    adicionais: r.data.adicionais,
    beneficios: r.data.beneficios,
    outros_descontos: r.data.outros_descontos,
    observacoes: r.data.observacoes ?? null,
    horas_extras: calc.horasExtras,
    inss: calc.inss,
    irrf: calc.irrf,
    fgts: calc.fgts,
    descontos: calc.descontos,
    valor_liquido: calc.liquido,
  };
  // a competência pode ter sido fechada com esta tela aberta: registro fechado não muda
  const { data: salvo, error } = await supabase.from("payroll_records").update(patch).eq("id", id).eq("status", "rascunho").select("id");
  if (error) {
    console.error("[rh/folha] salvar o registro:", mensagemDoErro(error));
    return { erro: "Não foi possível salvar. Nada foi alterado. Tente de novo." };
  }
  if (!salvo.length) return { erro: "Competência fechada. Reabra a competência para editar." };

  const dif = diferencas(registro, patch);
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "editar",
    entidade: "payroll_records",
    registroId: id,
    anterior: dif.anterior,
    novo: dif.novo,
  });
  revalidatePath("/rh/folha");
  revalidatePath(`/rh/folha/${id}`);
  redirect(`/rh/folha?competencia=${registro.competencia}&salvo=1`);
}

// ---------- fechar / pagar / reabrir ----------

const FEITO = {
  fechada: { ok: "Competência fechada.", nada: "Nenhum registro em elaboração para fechar. Atualize a página e confira." },
  paga: { ok: "Competência marcada como paga.", nada: "Nenhum registro fechado para marcar como pago. Atualize a página e confira." },
  rascunho: { ok: "Competência reaberta.", nada: "Nenhum registro nesta competência. Atualize a página e confira." },
} as const;

export async function alterarStatusFolha(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoDoRh("/rh/folha");
  const competencia = texto(fd, "competencia");
  const status = texto(fd, "status");
  if (!sessao || (status === "rascunho" && sessao.papel !== "admin")) return { erro: SEM_PERMISSAO }; // reabrir é só do admin
  if (!competenciaValida(competencia)) return { erro: MES_INVALIDO };
  if (status !== "fechada" && status !== "paga" && status !== "rascunho") return { erro: "Escolha fechar, marcar como paga ou reabrir." };

  const agora = new Date().toISOString();
  const patch: Atualizar<"payroll_records"> =
    status === "fechada"
      ? { status, fechada_em: agora }
      : status === "paga"
        ? { status, paga_em: agora }
        : { status, fechada_em: null, paga_em: null };
  const statusAnterior = status === "fechada" ? "rascunho" : status === "paga" ? "fechada" : undefined;

  const supabase = await createClient();
  let consulta = supabase.from("payroll_records").update(patch, { count: "exact" }).eq("competencia", competencia);
  if (statusAnterior) consulta = consulta.eq("status", statusAnterior);
  const { error, count } = await consulta;
  if (error) {
    console.error("[rh/folha] mudar a situação:", mensagemDoErro(error));
    return { erro: "Não foi possível mudar a situação da folha. Nada foi alterado. Tente de novo." };
  }
  if (!count) return { erro: FEITO[status].nada };

  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: status === "rascunho" ? "reativar" : "editar",
    entidade: "payroll_records",
    anterior: { competencia, status: statusAnterior ?? "fechada/paga" },
    novo: { competencia, status, registros: count },
  });
  revalidatePath("/rh/folha");
  return { ok: FEITO[status].ok };
}

// ---------- holerite ----------

export async function enviarHolerite(id: string, _prev: EstadoFolha, fd: FormData): Promise<EstadoFolha> {
  const sessao = await sessaoDoRh("/rh/folha");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const { arquivo, erro: erroArquivo, descartar } = await lerDocumento(fd, { obrigatorio: true });
  if (!arquivo) return { erro: "Confira o arquivo.", erros: { arquivo: erroArquivo ?? "Escolha um arquivo." } };

  const supabase = await createClient();
  const { data: registro, error: erroLeitura } = await supabase
    .from("payroll_records")
    .select("id, employee_id, competencia, storage_path")
    .eq("id", id)
    .maybeSingle();
  if (erroLeitura) {
    console.error("[rh/folha] ler o registro:", mensagemDoErro(erroLeitura));
    return { erro: "Não foi possível abrir o registro agora. Tente de novo." };
  }
  if (!registro) return { erro: "Registro não encontrado." };

  const caminho = `folha/${registro.employee_id}/${registro.competencia}-${crypto.randomUUID()}-${nomeSeguro(arquivo.name)}`;
  if (!(await guardarDocumento(supabase, caminho, arquivo))) return { erro: "Não foi possível guardar o arquivo. Tente de novo." };

  const { data: salvo, error } = await supabase.from("payroll_records").update({ storage_path: caminho }).eq("id", id).select("id");
  if (error || !salvo.length) {
    if (error) console.error("[rh/folha] anexar o holerite:", mensagemDoErro(error));
    if (error && !error.code) return { erro: SEM_CONFIRMACAO };
    await apagarDocumento(supabase, caminho);
    return { erro: "Não foi possível registrar o holerite. Tente de novo." };
  }
  await descartar();
  // o antigo só sai depois que o novo ficou gravado
  if (registro.storage_path) await apagarDocumento(supabase, registro.storage_path);

  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "editar",
    entidade: "payroll_records",
    registroId: id,
    anterior: { holerite: !!registro.storage_path },
    novo: { holerite: true, competencia: registro.competencia },
  });
  revalidatePath(`/rh/folha/${id}`);
  revalidatePath("/rh/folha");
  return { ok: "Holerite anexado." };
}
