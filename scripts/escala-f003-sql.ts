// Parte 2: lê a escala montada por escala-f003.ts (via import dinâmico do mesmo código) e grava SQL em partes pequenas.
// Uso: tsx escala-f003-sql.ts  (gera sql-<FIM>/NN.sql: insert vazio + updates por pessoa / por bloco de dias)
import { writeFileSync, mkdirSync } from "node:fs";
import { escala, cfg, BRANCH, INICIO, FIM, ano, mes } from "./escala-f003";

const lote = crypto.randomUUID();
const ID = crypto.randomUUID();
const dir = `${import.meta.dirname}/sql-escala-f003/${FIM}`;
mkdirSync(dir, { recursive: true });
const partes: string[] = [];
partes.push(`insert into esc_simulacoes (id, lote, branch_id, opcao, ano, mes, inicio, fim, jornada_semanal, folgas_permitidas, config, equipe, cobertura, alertas, alertas_base, criado_por)
values ('${ID}', '${lote}', '${BRANCH}', 1, ${ano}, ${mes}, '${INICIO}', '${FIM}', 40, '{2,3,4,6}', $j$${JSON.stringify(cfg)}$j$, '[]', '[]', '[]', '[]', 'd7e9deaf-c7a2-4187-b630-f2f65d77fb3b') returning id;`);
for (const p of escala.equipe) partes.push(`update esc_simulacoes set equipe = equipe || $j$${JSON.stringify([p])}$j$::jsonb where id='${ID}' returning jsonb_array_length(equipe);`);
for (let i = 0; i < escala.cobertura.length; i += 8) partes.push(`update esc_simulacoes set cobertura = cobertura || $j$${JSON.stringify(escala.cobertura.slice(i, i + 8))}$j$::jsonb where id='${ID}' returning jsonb_array_length(cobertura);`);
partes.push(`update esc_simulacoes set alertas = $j$${JSON.stringify(escala.alertas)}$j$::jsonb, alertas_base = $j$${JSON.stringify(escala.alertasBase)}$j$::jsonb where id='${ID}' returning qtd_alertas;`);
partes.forEach((s, i) => writeFileSync(`${dir}/${String(i + 1).padStart(2, "0")}.sql`, s));
console.log(`\n${partes.length} partes em ${dir}: ` + partes.map((s) => s.length).join(","));
