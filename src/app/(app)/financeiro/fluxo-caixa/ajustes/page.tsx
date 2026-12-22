import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { acessoFluxo, categoriasDespesaOmie, compartilhamentosFluxo, falhasLeituraOmie, regrasFluxo, ROTA_FLUXO, ultimasImportacoesPagar } from "@/lib/data/fluxo-caixa";
import { classificador } from "@/lib/fluxo-caixa/classes";
import { AvisoOmie } from "../aviso-omie";
import { CategoriasLugar } from "../categorias-lugar";
import { Compartilhar } from "../compartilhar";
import { ImportarPagar } from "../importar-pagar";
import { SincronizarPagar } from "../sincronizar-pagar";

export const metadata = { title: "Ajustes do fluxo de caixa" };
// a sincronização manual lê o Omie das duas empresas (pode passar de um minuto)
export const maxDuration = 300;

/** Tudo o que não precisa ficar na tela do dia a dia: importar o a pagar do Omie, onde cada categoria entra e quem vê a tela. */
export default async function AjustesFluxoPage() {
  const sessao = await exigirAcesso(ROTA_FLUXO);
  const [acesso, importacoes, regras, categoriasOmie, falhasOmie] = await Promise.all([acessoFluxo(sessao.id, sessao.papel), ultimasImportacoesPagar(), regrasFluxo(), categoriasDespesaOmie(), falhasLeituraOmie()]);
  const comp = acesso.compartilhar ? await compartilhamentosFluxo() : null;
  const classifica = classificador(regras);
  const ultimaSinc = importacoes.find((i) => i.arquivo.startsWith("Omie (sincronização"));
  const itensCategoria = categoriasOmie.map((c) => ({ ...c, ...classifica(c.grupo, c.categoria) }));

  return (
    <>
      <PageHeader
        eyebrow="Financeiro"
        titulo="Ajustes do fluxo de caixa"
        descricao="Importar o a pagar do Omie, escolher onde cada categoria entra no relatório e compartilhar a tela."
        acoes={
          <Link href={ROTA_FLUXO} className="rounded border px-3 py-1.5 text-sm hover:bg-muted">
            ← Voltar ao fluxo de caixa
          </Link>
        }
      />
      <div className="max-w-5xl space-y-4">
        <AvisoOmie falhas={falhasOmie} />
        <SincronizarPagar podeEditar={acesso.editar} ultima={ultimaSinc ? new Date(ultimaSinc.criado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : null} />
        <ImportarPagar importacoes={importacoes} podeEditar={acesso.editar} />
        <CategoriasLugar itens={itensCategoria} podeEditar={acesso.editar} />
        {comp && <Compartilhar acessos={comp.acessos} disponiveis={comp.disponiveis} />}
      </div>
    </>
  );
}
