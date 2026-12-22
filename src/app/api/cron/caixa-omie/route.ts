import { after, NextResponse } from "next/server";
import { mensagemDoErro } from "@/lib/data/consulta";
import { coletarCaixaOmie } from "@/lib/financeiro/caixa-omie";
import { coletarEncargosOmie } from "@/lib/financeiro/encargos-omie";
import { pluralizar } from "@/lib/formatos";
import { comRegistro } from "@/lib/robos/execucao";
import { entrarRobo } from "@/lib/seguranca/cron";

// Robô do caixa do Omie dia a dia (a cada 10 minutos, à noite e de madrugada, para não disputar a API do Omie com quem
// está usando a conciliação): quem chama é o banco (pg_cron + pg_net, migração 0129), com a mesma senha do robô de
// vendas de hoje (Vault; sistema_config 'vendas_hoje_token' guarda só o hash; o CRON_SECRET também vale).
// Responde na hora e busca depois (after). Só leitura no Omie. Na mesma rodada, depois do caixa, lê os juros, multas
// e descontos das baixas de contas a pagar (encargos-omie.ts, migração 0205).
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };

type Leitura = { pendentes: number; feitos: string[]; erros: string[]; quebrou?: boolean };
/** Uma das leituras da rodada: se ela quebrar, a outra segue. */
const tentar = (ler: Promise<Leitura>) => ler.catch((e: unknown): Leitura => ({ pendentes: 0, feitos: [], erros: [mensagemDoErro(e)], quebrou: true }));
const texto = (l: Leitura) => (l.quebrou ? "a leitura falhou" : l.pendentes ? `${l.feitos.length} de ${pluralizar(l.pendentes, "dia lido", "dias lidos")}` : "nada para buscar");

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req, { peloBanco: true });
  if (recusa) return recusa;

  after(() =>
    comRegistro(admin, "caixa-omie", async () => {
      const inicio = Date.now();
      const caixa = await tentar(coletarCaixaOmie(admin, 160_000));
      // depois do caixa, com o tempo que sobrou: juros, multas e descontos das baixas (só leitura no Omie)
      const encargos = await tentar(coletarEncargosOmie(admin, 250_000 - (Date.now() - inicio)));
      const pendentes = caixa.pendentes + encargos.pendentes;
      const feitos = caixa.feitos.length + encargos.feitos.length;
      const comErro = caixa.erros.length + encargos.erros.length > 0;
      const detalhes = { caixa: { ...caixa, erros: caixa.erros.slice(0, 6) }, encargos: { ...encargos, erros: encargos.erros.slice(0, 6) } };
      if (!pendentes && !comErro) return { situacao: "pulada" as const, resumo: "Nada para buscar: os dias já estavam guardados.", detalhes };
      const certo = !comErro && feitos === pendentes;
      return {
        situacao: certo ? ("ok" as const) : comErro && !feitos ? ("erro" as const) : ("parcial" as const),
        resumo: `Caixa: ${texto(caixa)}. Juros, multas e descontos: ${texto(encargos)}.${certo ? "" : " O que faltou fica para a próxima rodada."}`,
        detalhes,
      };
    }).catch(() => {}), // o erro já ficou registrado
  );
  return NextResponse.json({ aceito: true }, { status: 202, headers: semCache });
}
