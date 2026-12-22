// Encerra a homologação que está no ar (portal, API e Postgres). Só mexe no que o iniciar.mjs abriu.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { desligarPelaPasta } from "./banco.mjs";
import { ARQUIVO_PROCESSOS, URL_API, chaves } from "./config.mjs";

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const vivo = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

/** Linha de comando do processo: confere que o PID guardado ainda é o nosso, e não outro programa que herdou o número. */
function comandoDoProcesso(pid) {
  const r = process.platform === "win32"
    ? spawnSync("powershell", ["-NoProfile", "-Command", `(Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(pid)}').CommandLine`], { encoding: "utf8", windowsHide: true })
    : spawnSync("ps", ["-p", String(Number(pid)), "-o", "args="], { encoding: "utf8" });
  return r.stdout ?? "";
}

const processos = fs.existsSync(ARQUIVO_PROCESSOS) ? JSON.parse(fs.readFileSync(ARQUIVO_PROCESSOS, "utf8")) : null;
const pediu = await fetch(`${URL_API}/homologacao/parar`, { method: "POST", headers: { "x-controle": chaves().controle }, signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);

if (pediu) {
  for (let i = 0; i < 600 && processos && vivo(processos.pid); i++) await dormir(100);
  if (processos && vivo(processos.pid)) {
    console.error(`O processo ${processos.pid} ainda está encerrando. Tente de novo em instantes.`);
    process.exitCode = 1;
  } else console.log("Homologação encerrada.");
} else {
  // a API não respondeu: o dono travou ou morreu
  let fez = false;
  if (processos && vivo(processos.pid) && /homologacao[\\/]iniciar\.mjs/.test(comandoDoProcesso(processos.pid))) {
    process.kill(processos.pid); // o vigia desliga o portal e o banco quando o dono some
    fez = true;
    await dormir(3000);
  }
  fez = (await desligarPelaPasta()) || fez;
  fs.rmSync(ARQUIVO_PROCESSOS, { force: true });
  console.log(fez ? "Homologação encerrada (a API não respondia)." : "A homologação não estava no ar.");
}
