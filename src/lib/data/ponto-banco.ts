// Banco de horas: regras da empresa, acordos assinados e vencimento das horas de cada funcionário (0195).
import { cache } from "react";
import { calcularVencimentos, REGRAS_PADRAO, type EventoBanco, type RegrasBanco, type Vencimentos } from "@/lib/ponto/banco-regras";
import { createClient } from "@/lib/supabase/server";
import type { BancoFunc } from "./ponto";

export const obterRegrasBanco = cache(async (): Promise<RegrasBanco> => {
  const supabase = await createClient();
  const { data } = await supabase.from("ponto_banco_regras").select("*").maybeSingle();
  if (!data) return REGRAS_PADRAO;
  return {
    tipoAcordo: data.tipo_acordo === "coletivo" ? "coletivo" : "individual",
    prazoMeses: data.prazo_meses,
    limitePositivoMin: data.limite_positivo_min,
    limiteNegativoMin: data.limite_negativo_min,
    adicionalPct: Number(data.adicional_pct),
    vigenteDesde: data.vigente_desde,
    observacao: data.observacao,
    atualizadoEm: data.atualizado_em,
  };
});

export type AcordoBanco = { employee_id: string; tipo: string; assinado_em: string; observacao: string | null };

/** Acordos assinados dos funcionários (o RLS mostra só os que a pessoa vê no ponto). */
export async function listarAcordos(ids: string[]): Promise<Map<string, AcordoBanco>> {
  const out = new Map<string, AcordoBanco>();
  if (!ids.length) return out;
  const supabase = await createClient();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase.from("ponto_banco_acordos").select("employee_id, tipo, assinado_em, observacao").in("employee_id", ids.slice(i, i + 150));
    if (error) throw new Error(error.message);
    for (const a of data ?? []) out.set(a.employee_id, a);
  }
  return out;
}

const ultimoDia = (competencia: string) => {
  const [a, m] = competencia.split("-").map(Number);
  return `${competencia}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

/** Linha do tempo do banco para o vencimento: lançamentos gravados + meses abertos (no último dia do mês). */
export function eventosDoBanco(b: BancoFunc): EventoBanco[] {
  return [
    ...b.movimentos.map((m) => ({ data: m.data, minutos: m.minutos, pagamento: m.tipo === "pagamento" })),
    ...b.meses.filter((m) => !m.fechado && m.saldo !== 0).map((m) => ({ data: ultimoDia(m.competencia), minutos: m.saldo })),
  ];
}

export const vencimentosDo = (b: BancoFunc, regras: RegrasBanco, hoje: string): Vencimentos => calcularVencimentos(eventosDoBanco(b), regras, hoje);
