import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { acessoFluxo, categoriasDespesaOmie, compartilhamentosFluxo, regrasFluxo, ROTA_FLUXO, ultimasImportacoesPagar } from "@/lib/data/fluxo-caixa";
import { classificador } from "@/lib/fluxo-caixa/classes";
import { CategoriasLugar } from "../categorias-lugar";
import { Compartilhar } from "../compartilhar";
import { ImportarPagar } from "../importar-pagar";

export const metadata = { title: "Ajustes do fluxo de caixa" };

/** Tudo o que não precisa ficar na tela do dia a dia: importar o a pagar do Omie, onde cada categoria entra e quem vê a tela. */
export default async function AjustesFluxoPage() {
  const sessao = await exigirAcesso(ROTA_FLUXO);
  const [acesso, importacoes, regras, categoriasOmie] = await Promise.all([acessoFluxo(sessao.id, sessao.papel), ultimasImportacoesPagar(), regrasFluxo(), categoriasDespesaOmie()]);
  const comp = acesso.compartilhar ? await compartilhamentosFluxo() : null;
  const classifica = classificador(regras);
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
        <ImportarPagar importacoes={importacoes} podeEditar={acesso.editar} />
        <CategoriasLugar itens={itensCategoria} podeEditar={acesso.editar} />
        {comp && <Compartilhar acessos={comp.acessos} disponiveis={comp.disponiveis} />}
      </div>
    </>
  );
}
