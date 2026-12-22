import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AvisoAtencao } from "@/components/form/campo";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { exigirAcesso } from "@/lib/auth/session";
import { podeEscreverCompras } from "@/lib/compras/permissao";
import { opcoesDeFabricantes } from "@/lib/data/agenda-compras";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { FormAgenda } from "../formularios";

export const metadata = { title: "Nova agenda de compras" };

export default async function NovaAgendaPage() {
  const sessao = await exigirAcesso("/compras/agenda");
  if (!(await podeEscreverCompras(sessao.papel))) redirect("/compras/agenda");
  const opcoes = await opcoesDeFabricantes();
  return (
    <>
      <PageHeader
        eyebrow="Compras · Agenda"
        titulo="Nova agenda de compras"
        descricao="Escolha o fabricante (ou os fabricantes do mesmo pedido), os dias em que se compra dele e os prazos. O pedido sugerido sai sozinho da foto do Click."
        acoes={
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/compras/agenda" />}>
            <ArrowLeft data-icon="inline-start" />
            Agenda
          </Button>
        }
      />
      {!opcoes.length && (
        <div className="mb-4">
          <AvisoAtencao mensagem="A lista de fabricantes vem da foto de produtos do Click, que ainda não chegou. Dá para criar depois que o robô trouxer os produtos (todo dia de manhã)." />
        </div>
      )}
      <section className="rounded-xl border bg-card p-5">
        <FormAgenda
          opcoes={opcoes}
          valores={{ nome: "", fabricantes: [], dias_semana: [], a_cada_semanas: 1, entrega_dias: 2, seguranca_dias: 3, pedido_minimo: 0, comprador: "", observacao: "", ativo: true, inicio: hojeNoBrasil() }}
        />
      </section>
    </>
  );
}
