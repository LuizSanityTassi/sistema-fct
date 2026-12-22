// Escala da F003 (Rio Maina) com as regras combinadas com o Luiz em 26/11/2026 (ver docs/ESCALAS.md ou memória):
// uso: npx tsx scripts/escala-f003.ts 2027-01-01 2027-01-31  → monta a escala e imprime. Quem grava são os outros:
// escala-f003-sql.ts (rascunho no simulador), escala-f003-xlsx.ts e escala-f003-excel-sistema.ts (planilhas).
import { gerarOpcoes, recalcular, diasDoPeriodo, semanasDaPessoa, type ConfigFilial, type Colaborador, type Turno, type Dia } from "../src/lib/escalas/motor";

export const BRANCH = "087f74bc-b301-43a4-a0b6-4b9338a808f1";
export const cfg: ConfigFilial = {
  branchId: BRANCH, codigo: "F003", nome: "RIO MAINA",
  horarios: { dom: null, seg: { abre: "08:00", fecha: "22:00" }, ter: { abre: "08:00", fecha: "22:00" }, qua: { abre: "08:00", fecha: "22:00" }, qui: { abre: "08:00", fecha: "22:00" }, sex: { abre: "08:00", fecha: "22:00" }, sab: { abre: "08:00", fecha: "21:00" } },
  minimos: { farmaceutico: 1 }, acordoJornadaEstendida: false, folgasPermitidas: [2, 3, 4, 6],
};
const P = {
  alexandra: "b33d3eee-d610-424d-b0a4-24a8bbef7d7f", amanda: "e63a9c79-29c0-4ca7-808e-c1771d3860c3", glaucia: "5b53117f-a891-45d1-a2d3-0e0221c32fc8",
  leonardo: "e9f8d913-0001-4d37-a5c5-f28080fabeb4", rauane: "a994772b-ca83-444e-987c-0dc8f64240bd", samantha: "c0415e7f-4b40-4bd2-b6f8-1b104b04147e", vania: "fd2b3ac1-6a0b-4470-8e6b-393b968f84e8",
};
const equipe: Colaborador[] = [
  { id: P.alexandra, nome: "ALEXANDRA PEIXOTO", funcao: "atendente", situacao: "ativo", horasDia: null, intervaloMin: 60, regime: "5x2" },
  { id: P.amanda, nome: "AMANDA ROVARIS FERNANDES", funcao: "atendente", situacao: "ativo", horasDia: null, intervaloMin: 60, regime: "5x2" },
  { id: P.glaucia, nome: "GLAUCIA DA ROCHA SOUZA", funcao: "farmaceutico", situacao: "ativo", horasDia: null, intervaloMin: 60, regime: "5x2" },
  { id: P.leonardo, nome: "LEONARDO COLOMBO PIROLA", funcao: "gerente", situacao: "ativo", horasDia: null, intervaloMin: 60, regime: "5x2" },
  { id: P.rauane, nome: "RAUANE TEIXEIRA PARANHOS", funcao: "atendente", situacao: "ativo", horasDia: null, intervaloMin: 60, regime: "5x2" },
  { id: P.samantha, nome: "SAMANTHA CASAGRANDE NUERNBERG", funcao: "farmaceutico", situacao: "ativo", horasDia: null, intervaloMin: 60, regime: "5x2" },
  { id: P.vania, nome: "VANIA MARIA DA SILVA DE VARGAS", funcao: "atendente", situacao: "ativo", horasDia: null, intervaloMin: 60, regime: "5x2" },
];

export const INICIO = process.argv[2] ?? "2026-12-01";
export const FIM = process.argv[3] ?? "2026-12-31";
export const ano = Number(FIM.slice(0, 4)), mes = Number(FIM.slice(5, 7));
export const [escala] = gerarOpcoes(cfg, equipe, { ano, mes, jornadaSemanal: 40, opcoes: 1, inicio: INICIO, fim: FIM, semFolgas: true });

const trabalho = (t: Turno, ini: string, fim: string, alm: string, almFim: string) =>
  Object.assign(t, { status: "trabalho", horas: 8, inicio: ini, fim, intervaloInicio: alm, intervaloFim: almFim, intervaloMin: 60 } satisfies Partial<Turno>);
const folga = (t: Turno) => Object.assign(t, { status: "folga", horas: 0, inicio: "", fim: "", intervaloInicio: "", intervaloFim: "", intervaloMin: 0 } satisfies Partial<Turno>);

// Turnos padrão (8 h + 1 h de intervalo)
const ABRE = ["08:00", "17:00"] as const, FECHA = ["13:00", "22:00"] as const, SAB_M = ["08:00", "17:00"] as const, SAB_T = ["12:00", "21:00"] as const;

// Rodízio do sábado entre as atendentes: a ordem de quem folga no sábado, semana a semana
const RODIZIO = [P.alexandra, P.amanda, P.rauane, P.vania];
const FOLGAS_SEMANA: Dia[] = ["ter", "qua", "qui"];
const ABERTURA = new Set([P.amanda, P.vania]); // 08–17; Alexandra e Rauane fecham (13–22)

const dias = diasDoPeriodo(escala);
// semana corrida contada desde a segunda-feira (para o rodízio continuar de um período a outro)
const segundaCorrida = (iso: string) => Math.floor((Date.parse(`${iso}T00:00:00Z`) / 86_400_000 - 4) / 7); // 1970-01-05 foi segunda
const SEMANA0 = segundaCorrida("2026-11-30"); // semana do sábado 05/12/2026 = 0 (Alexandra folga; Glaucia 08–17)

for (const p of escala.equipe) {
  for (const d of dias) {
    const t = p.turnos.find((x) => x.data === d.data)!;
    if (d.dia === "dom") continue; // loja fechada (já vem 'fechado')
    const w = segundaCorrida(d.iso) - SEMANA0;
    if (p.id === P.leonardo) {
      if (d.dia === "sab") folga(t);
      else trabalho(t, ABRE[0], ABRE[1], "11:30", "12:30");
      continue;
    }
    if (p.id === P.glaucia || p.id === P.samantha) {
      const ehGlaucia = p.id === P.glaucia;
      if (ehGlaucia && d.dia === "seg") { folga(t); continue; }
      if (!ehGlaucia && d.dia === "sex") { folga(t); continue; }
      if (d.dia === "sab") {
        const glauciaManha = ((w % 2) + 2) % 2 === 0;
        const manha = ehGlaucia === glauciaManha;
        if (manha) trabalho(t, SAB_M[0], SAB_M[1], "12:00", "13:00");
        else trabalho(t, SAB_T[0], SAB_T[1], "16:00", "17:00");
        continue;
      }
      if (ehGlaucia) trabalho(t, ABRE[0], ABRE[1], "13:00", "14:00");
      else trabalho(t, FECHA[0], FECHA[1], "14:00", "15:00");
      continue;
    }
    // atendentes
    const folgaSab = RODIZIO[((w % 4) + 4) % 4];
    const outras = RODIZIO.filter((id) => id !== folgaSab);
    const almAbre: [string, string] = p.id === P.amanda ? ["12:00", "13:00"] : ["13:00", "14:00"];
    const almFecha: [string, string] = p.id === P.alexandra ? ["17:00", "18:00"] : ["18:00", "19:00"];
    const almSabT: [string, string] = p.id === P.alexandra ? ["16:00", "17:00"] : ["17:00", "18:00"];
    if (d.dia === "sab") {
      if (p.id === folgaSab) { folga(t); continue; }
      if (ABERTURA.has(p.id)) trabalho(t, SAB_M[0], SAB_M[1], ...almAbre);
      else trabalho(t, SAB_T[0], SAB_T[1], ...almSabT);
      continue;
    }
    const j = outras.indexOf(p.id);
    if (j >= 0 && FOLGAS_SEMANA[(((j + w) % 3) + 3) % 3] === d.dia) { folga(t); continue; }
    if (ABERTURA.has(p.id)) trabalho(t, ABRE[0], ABRE[1], ...almAbre);
    else trabalho(t, FECHA[0], FECHA[1], ...almFecha);
  }
}
delete escala.semFolgas;
recalcular(cfg, escala);
escala.alertasBase = structuredClone(escala.alertas);

// --- impressão
const cab = dias.map((d) => `${String(d.data).padStart(2)}${d.dia.slice(0, 2)}`).join(" ");
console.log(`F003 ${INICIO} a ${FIM}\n${"".padEnd(10)} ${cab}`);
for (const p of escala.equipe) {
  const linha = p.turnos.map((t) => (t.status === "trabalho" ? ` ${t.inicio!.slice(0, 2)}h` : t.status === "folga" ? "  F " : "  - ")).join(" ");
  console.log(`${p.nome.split(" ")[0].padEnd(10)} ${linha}  ${p.totalHoras}h  média ${p.mediaSemanal.toFixed(1)}`);
}
console.log("\nSemanas por pessoa (dias/descansos/horas):");
for (const p of escala.equipe) console.log(p.nome.split(" ")[0].padEnd(10), semanasDaPessoa(escala, p).map((w) => `S${w.semana}:${w.dias.length}d/${w.descansos}/${w.horas}h`).join("  "));
console.log(`\nAlertas (${escala.alertas.length}):`);
for (const a of escala.alertas) console.log(`- [${a.severidade}] dia ${a.data ?? "--"}: ${a.mensagem}${a.faixas ? " [" + a.faixas.join(",") + "]" : ""}`);

