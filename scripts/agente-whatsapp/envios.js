// O que o agente já mandou e o que falta contar ao portal. Fica num arquivo (envios.json), gravado logo depois de cada
// mensagem: se o programa cair ou o computador desligar antes da rodada seguinte, ao voltar ele só confirma, sem mandar de novo.
"use strict";

const fs = require("node:fs");

const LEMBRAR = 1000; // envios que ele lembra (o portal desiste do que tem mais de 2 dias)
const POR_RODADA = 50; // resultados que o portal lê de cada vez
const MAXIMO_LOG = 2 * 1024 * 1024;

function abrirCaderno(arquivo, portal, log = () => {}) {
  let enviados = [];
  let resultados = [];
  if (fs.existsSync(arquivo)) {
    try {
      const lido = JSON.parse(fs.readFileSync(arquivo, "utf8"));
      // a numeração da fila é de cada portal: o que foi mandado por outro não vale aqui
      if (lido.portal === portal) [enviados, resultados] = [[...lido.enviados], [...lido.resultados]];
    } catch (e) {
      log("Não consegui ler o envios.json; começo um novo:", e.message);
    }
  }
  const gravar = () => {
    try {
      const novo = `${arquivo}.novo`;
      fs.writeFileSync(novo, JSON.stringify({ portal, enviados, resultados }), { flush: true });
      fs.renameSync(novo, arquivo); // troca de uma vez só: uma queda no meio não deixa o arquivo pela metade
    } catch (e) {
      log("Não consegui gravar o envios.json:", e.message);
    }
  };
  return {
    jaEnviado: (id) => enviados.includes(id),
    anotar(r) {
      if (r.ok && !enviados.includes(r.id)) enviados = [...enviados, r.id].slice(-LEMBRAR);
      resultados = [...resultados.filter((x) => x.id !== r.id), r];
      gravar();
    },
    resultados: () => resultados.slice(0, POR_RODADA),
    confirmar(ouvidos) {
      if (!ouvidos.length) return;
      resultados = resultados.filter((r) => !ouvidos.includes(r));
      gravar();
    },
  };
}

/** Uma volta: conta ao portal o que já foi mandado, recebe o que mandar agora e manda. Devolve se o portal respondeu bem. */
async function rodada({ caderno, corpo, grupos, perguntar, enviar, espera, log }) {
  // sem a lista de grupos a volta continua: ela só alimenta a tela do portal
  const lista = await grupos().catch((e) => log("O WhatsApp não devolveu a lista de grupos:", e?.message || e));
  const contados = caderno.resultados();
  const resposta = await perguntar({ ...corpo, ...(lista && { grupos: lista }), resultados: contados });
  if (!resposta.ok) {
    log("O portal recusou:", resposta.erro);
    return false;
  }
  caderno.confirmar(contados);
  for (const p of resposta.pendentes || []) {
    if (caderno.jaEnviado(p.id)) {
      caderno.anotar({ id: p.id, ok: true }); // já foi, mas o portal não anotou: conta de novo, sem mandar outra vez
      continue;
    }
    try {
      await enviar(p);
      caderno.anotar({ id: p.id, ok: true });
      log(`Enviado #${p.id} para o grupo ${p.grupo}.`);
    } catch (e) {
      const erro = String(e?.message || e).slice(0, 200);
      caderno.anotar({ id: p.id, ok: false, erro });
      log(`Falhou #${p.id}:`, erro);
    }
    await espera(1500);
  }
  return true;
}

/** Acrescenta uma linha ao registro. Ao passar do limite, o atual vira o "-antigo" (só o último fica) e começa outro. */
function anotarNoLog(arquivo, linha, maximo = MAXIMO_LOG) {
  if (fs.existsSync(arquivo) && fs.statSync(arquivo).size > maximo) fs.renameSync(arquivo, arquivo.replace(/(\.\w+)?$/, "-antigo$1"));
  fs.appendFileSync(arquivo, linha + "\n");
}

module.exports = { abrirCaderno, rodada, anotarNoLog };
