import { NextResponse } from "next/server";
import { importarEspelhoPdf } from "@/lib/compras/importar-espelho";
import { buscarEspelhoNotasTrier } from "@/lib/conciliacao/trier-robo";
import { credenciaisTrierServico, motivoSemTrier } from "@/lib/integracoes/segredos";
import { comRegistro, type ResultadoRodada } from "@/lib/robos/execucao";
import { entrarRobo } from "@/lib/seguranca/cron";
import { diasAtras, hojeBrasil } from "@/lib/validacao/datas";

// Robô das notas de entrada (vercel.json → crons): gera no Trier o "Espelho Nota Fiscal Entrada" (Rel_0005) de todas
// as filiais e importa em Compras. Às 7h busca ontem e hoje (pega as notas lançadas depois da última passada); às 15h,
// só hoje. Reimportar nunca duplica (a nota é atualizada). Só a Vercel chama: "Authorization: Bearer <CRON_SECRET>".
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  const hoje = hojeBrasil();
  // de manhã (antes das 12h de Brasília) inclui ontem; à tarde, só hoje
  const hora = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date()));
  const de = hora < 12 ? diasAtras(1) : hoje;
  const periodo = [...new Set([de, hoje])].map((d) => d.split("-").reverse().join("/")).join(" a ");
  const executar = async (): Promise<ResultadoRodada & { corpo: object; status?: number }> => {
    const cred = await credenciaisTrierServico(admin);
    if (cred.erro) throw new Error(cred.erro);
    if (!cred.usuario || !cred.senha) return { situacao: "pulada", resumo: motivoSemTrier(cred), motivo: "desligada", corpo: { pulado: motivoSemTrier(cred) } };
    const gerado = await buscarEspelhoNotasTrier(cred, de, hoje, 210_000);
    if ("semMovimento" in gerado) return { situacao: "ok", resumo: `${periodo}: o Trier não tem nota lançada.`, registros: { processados: 0, erros: 0 }, corpo: { de, ate: hoje, semMovimento: true } };
    const nome = `Trier espelho notas ${de.split("-").reverse().join("-")} a ${hoje.split("-").reverse().join("-")}.pdf`;
    const r = await importarEspelhoPdf(admin, new Uint8Array(gerado.pdf), nome, "Robô do Trier", "robo");
    const resumo = { de, ate: hoje, trierMs: gerado.ms, erro: r.erro, ok: r.ok, avisos: r.avisos.length };
    return { situacao: r.erro ? "erro" : "ok", resumo: `${periodo}: ${r.erro ?? r.ok ?? "importado"}`, detalhes: { trierMs: gerado.ms, avisos: r.avisos.length }, corpo: resumo, status: r.erro ? 500 : 200 };
  };
  try {
    const { corpo, status } = await comRegistro(admin, "compras-trier", executar);
    return NextResponse.json(corpo, { status: status ?? 200, headers: semCache });
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    // a falha fica registrada para o Compras ver em Importar
    await admin.from("cmp_importacoes").insert({ tipo: "notas", arquivo: `Robô do Trier ${de} a ${hoje}`, criado_por_nome: "Robô do Trier", resumo: { origem: "robo", erro: erro.slice(0, 500) } });
    return NextResponse.json({ erro }, { status: 500, headers: semCache });
  }
}
