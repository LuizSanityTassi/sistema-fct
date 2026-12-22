// Vigia: espera o processo dono sumir (a entrada fecha, até num taskkill) e desliga o que ele deixou aberto.
// O dono manda uma linha JSON por coisa aberta: {"id":"pg","comando":["pg_ctl","stop",...]}; sem "comando" = já fechou.
import { spawnSync } from "node:child_process";
import readline from "node:readline";

const abertos = new Map();
readline.createInterface({ input: process.stdin }).on("line", (linha) => {
  const { id, comando } = JSON.parse(linha);
  if (comando) abertos.set(id, comando);
  else abertos.delete(id);
}).on("close", () => {
  // do último aberto para o primeiro: o portal antes do banco
  for (const [programa, ...args] of [...abertos.values()].reverse()) spawnSync(programa, args, { windowsHide: true, stdio: "ignore" });
  process.exit(0);
});
