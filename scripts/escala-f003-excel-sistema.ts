// Excel da F003 no formato do simulador (o mesmo de /api/escalas/exportar), a partir da escala montada por escala-f003.ts.
// Uso: NODE_OPTIONS=--conditions=react-server npx tsx scripts/escala-f003-excel-sistema.ts 2026-12-01 2026-12-31 "C:\...\saida.xlsx"
// (a condição react-server é para o import "server-only" do excel.ts não travar fora do Next)
import { writeFileSync } from "node:fs";
import { escala, cfg, INICIO, FIM } from "./escala-f003";
import { gerarExcelEscala } from "../src/lib/escalas/excel";
import type { Simulacao } from "../src/lib/data/escalas";

const sim: Simulacao = {
  ...escala,
  id: process.env.SIM_ID ?? "a1b2c3d4-0f03-4d3c-9e1a-20261201f003",
  lote: process.env.SIM_LOTE ?? "39a2ee54-e18f-40db-9546-767dac943a6d",
  branchId: cfg.branchId,
  opcao: 1,
  situacao: "rascunho",
  continua: false,
  config: cfg,
  analisadoEm: null,
  criadoEm: new Date().toISOString(),
  atualizadoEm: new Date().toISOString(),
  publicadoEm: null,
  autor: "Luiz",
  publicador: null,
  filial: { id: cfg.branchId, codigo: cfg.codigo, nome: cfg.nome },
};
const situacao = sim.alertas.length ? "rascunho-com-pendencias" : "rascunho";
const saida = process.argv[4] ?? `escala-5x2-${cfg.codigo}-${sim.ano}-${String(sim.mes).padStart(2, "0")}-opcao1-${situacao}.xlsx`;
writeFileSync(saida, gerarExcelEscala([sim]));
console.log(`Excel do simulador (${INICIO} a ${FIM}): ${saida}`);
