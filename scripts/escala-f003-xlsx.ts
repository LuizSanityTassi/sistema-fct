// Planilha Excel da escala da F003 (gerada por escala-f003.ts): aba ESCALA (grade igual à tela), TURNOS (entrada, almoço,
// saída por dia) e FOLGAS. Uso: npx tsx scripts/escala-f003-xlsx.ts 2026-12-01 2026-12-31 "C:\Users\User\Desktop\Escala F003 dezembro 2026.xlsx"
import * as XLSX from "xlsx";
import { escala, cfg, INICIO, FIM } from "./escala-f003";
import { diasDoPeriodo, ROTULO_DIA, ROTULO_FUNCAO, rotuloPeriodo } from "../src/lib/escalas/motor";

const saida = process.argv[4] ?? `Escala ${cfg.codigo} ${INICIO} a ${FIM}.xlsx`;
const dias = diasDoPeriodo(escala);
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const wb = XLSX.utils.book_new();

function aba(nome: string, linhas: (string | number | null)[][], larguras: number[]) {
  const ws = XLSX.utils.aoa_to_sheet(linhas);
  ws["!cols"] = larguras.map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, ws, nome);
}

// ESCALA: grade com a entrada de cada dia (F = folga, — = loja fechada)
const titulo = `ESCALA ${cfg.codigo} ${cfg.nome} · ${MESES[escala.mes - 1]}/${escala.ano} (${rotuloPeriodo(escala)})`;
const cab1 = ["Colaborador", "Função", ...dias.map((d) => d.data)];
const cab2 = ["", "", ...dias.map((d) => ROTULO_DIA[d.dia])];
const grade = escala.equipe.map((p) => [
  p.nome,
  ROTULO_FUNCAO[p.funcao],
  ...p.turnos.map((t) => (t.status === "trabalho" ? `${t.inicio}-${t.fim}` : t.status === "folga" ? "F" : t.status === "fechado" ? "—" : t.status)),
  p.totalHoras,
]);
aba(
  "ESCALA",
  [
    [titulo],
    [`Loja: seg a sex ${cfg.horarios.seg?.abre}–${cfg.horarios.seg?.fecha} · sáb ${cfg.horarios.sab?.abre}–${cfg.horarios.sab?.fecha} · dom fechada. F = folga, — = fechada. Turnos de 8 h + 1 h de almoço.`],
    [],
    [...cab1, "Horas"],
    cab2,
    ...grade,
  ],
  [32, 14, ...dias.map(() => 12), 8],
);

// TURNOS: uma linha por pessoa e dia
const turnos: (string | number | null)[][] = [["Colaborador", "Função", "Data", "Dia", "Situação", "Entrada", "Almoço", "Retorno", "Saída", "Horas"]];
for (const p of escala.equipe)
  for (const t of p.turnos) {
    const d = dias.find((x) => x.data === t.data)!;
    turnos.push([
      p.nome,
      ROTULO_FUNCAO[p.funcao],
      `${String(d.data).padStart(2, "0")}/${String(d.mes).padStart(2, "0")}/${d.ano}`,
      ROTULO_DIA[d.dia],
      t.status === "trabalho" ? "Trabalho" : t.status === "folga" ? "Folga" : t.status === "fechado" ? "Loja fechada" : t.status,
      t.inicio || null,
      t.intervaloInicio || null,
      t.intervaloFim || null,
      t.fim || null,
      t.horas,
    ]);
  }
aba("TURNOS", turnos, [32, 14, 12, 6, 14, 9, 9, 9, 9, 7]);

// FOLGAS: dias de folga de cada pessoa + regra
const regra: Record<string, string> = {
  "GLAUCIA DA ROCHA SOUZA": "Folga fixa: domingo e segunda. Todo sábado, alternando 08–17 / 12–21 com a Samantha.",
  "SAMANTHA CASAGRANDE NUERNBERG": "Folga fixa: sexta e domingo. Todo sábado, alternando 08–17 / 12–21 com a Glaucia.",
  "LEONARDO COLOMBO PIROLA": "Segunda a sexta 08–17; folga sábado e domingo.",
};
const folgas: (string | number | null)[][] = [["Colaborador", "Função", "Folgas no período", "Sábados que trabalha", "Regra"]];
for (const p of escala.equipe) {
  const f = p.turnos.filter((t) => t.status === "folga").map((t) => `${String(t.data).padStart(2, "0")} (${ROTULO_DIA[t.dia]})`);
  const sab = p.turnos.filter((t) => t.status === "trabalho" && t.dia === "sab").map((t) => `${String(t.data).padStart(2, "0")} ${t.inicio}-${t.fim}`);
  folgas.push([p.nome, ROTULO_FUNCAO[p.funcao], f.join(", "), sab.join(", "), regra[p.nome] ?? "Rodízio: um sábado de folga a cada 4 semanas; nas outras semanas, folga na terça, quarta ou quinta (girando). Abertura 08–17 ou fechamento 13–22; sábado 08–17 ou 12–21."]);
}
aba("FOLGAS", folgas, [32, 14, 48, 60, 90]);

// PENDÊNCIAS da auditoria do simulador
const pend: (string | number | null)[][] = [["Dia", "Gravidade", "Pendência"]];
for (const a of escala.alertas) pend.push([a.data ?? null, a.severidade, a.mensagem]);
aba("PENDÊNCIAS", pend, [6, 10, 120]);

XLSX.writeFile(wb, saida);
console.log(`Planilha: ${saida}`);
