// Leituras de caixa que passam de 1.000 linhas: o que o robô das retiradas já buscou e os lotes da planilha POS.
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { lotesPos } from "@/lib/caixa/importar-pos";
import { coletarMovimentosCaixa } from "@/lib/caixa/movimentos";
import type { PedidoCaixaTrier } from "@/lib/conciliacao/trier-robo";
import type { CredenciaisTrier } from "@/lib/integracoes/segredos";
import type { Database } from "@/lib/supabase/types";
import { somarDias } from "@/lib/validacao/datas";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const { pedidos } = vi.hoisted(() => ({ pedidos: [] as PedidoCaixaTrier[] }));
vi.mock("@/lib/conciliacao/trier-robo", async (original) => ({
  ...(await original<typeof import("@/lib/conciliacao/trier-robo")>()),
  buscarMovimentosCaixaTrier: async (_: unknown, lista: PedidoCaixaTrier[]) => (pedidos.push(...lista), { restantes: [], ms: 1 }),
}));

const banco = (o: Opcoes) => supabaseFalso(o) as unknown as SupabaseClient<Database>;
const cred = { usuario: "robo", senha: "teste" } as CredenciaisTrier;
beforeEach(() => void pedidos.splice(0));

const DE = "2026-01-01";
const dias = Array.from({ length: 110 }, (_, i) => somarDias(DE, i));
const ATE = dias[dias.length - 1];
const lojas = Array.from({ length: 11 }, (_, i) => ({ id: `loja-${i + 10}`, codigo: `F${i + 10}`, nome: `Loja ${i + 10}`, ativo: true }));
const coletas = dias.flatMap((dia) => lojas.map((l) => ({ branch_id: l.id, dia, erro: null as string | null, coletado_em: "2026-06-01T10:00:00Z" })));

describe("robô das retiradas", () => {
  it("não busca de novo o que já tem, mesmo com mais de 1.000 dias de loja guardados", async () => {
    expect(coletas).toHaveLength(1210);
    const falta = coletas.map((c, i) => (i === 1205 ? { ...c, erro: "Trier fora do ar" } : c));
    const r = await coletarMovimentosCaixa(banco({ tabelas: { branches: lojas, caixa_movimentos_coletas: falta } }), cred, { de: DE, ate: ATE });
    expect(r.pedidos).toBe(1);
    expect(pedidos).toEqual([{ dia: falta[1205].dia, filial: Number(falta[1205].branch_id.slice(5)) }]);
  });

  it("se não der para ler o que já foi buscado, a rodada para com erro em vez de refazer tudo", async () => {
    const admin = banco({ tabelas: { branches: lojas }, falhar: (c) => (c.tabela === "caixa_movimentos_coletas" ? "tempo esgotado" : undefined) });
    await expect(coletarMovimentosCaixa(admin, cred, { de: DE, ate: ATE })).rejects.toThrow("tempo esgotado");
    expect(pedidos).toEqual([]);
  });
});

describe("lotes da planilha POS", () => {
  it("um lote com mais de 1.000 vendas mostra a soma inteira, e o lote anterior continua na lista", async () => {
    const linha = (i: number, lote: string, quando: string) => ({ id: `q${String(i).padStart(5, "0")}`, lote_importacao: lote, valor_quebra: 1.5, andamento: "pendente", competencia: "2026-12-01", coletado_em: quando, lancada_por_nome: "Financeiro" });
    const vendas = [...Array.from({ length: 1400 }, (_, i) => linha(i, "novo", "2026-12-10T10:00:00Z")), linha(1400, "antigo", "2026-12-03T10:00:00Z")];
    const lotes = await lotesPos(banco({ tabelas: { caixa_diferencas: vendas } }));
    expect(lotes.map((l) => [l.lote, l.qtd, l.valor])).toEqual([["novo", 1400, 2100], ["antigo", 1, 1.5]]);
  });
});
