import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { exigirAcesso, semAcesso } from "@/lib/auth/session";
import { podeEscreverCompras } from "@/lib/compras/permissao";
import { obterAgenda, opcoesDeFabricantes } from "@/lib/data/agenda-compras";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { FormAgenda } from "../../formularios";

export const metadata = { title: "Editar agenda de compras" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditarAgendaPage({ params }: PageProps<"/compras/agenda/[id]/editar">) {
  const [sessao, { id }] = await Promise.all([exigirAcesso("/compras/agenda"), params]);
  if (!(await podeEscreverCompras(sessao.papel))) semAcesso(`/compras/agenda/${id}/editar`);
  if (!UUID.test(id)) notFound();
  const [dados, opcoes] = await Promise.all([obterAgenda(id, hojeNoBrasil()), opcoesDeFabricantes()]);
  if (!dados) notFound();
  const a = dados.agenda;
  return (
    <>
      <PageHeader
        eyebrow="Compras · Agenda"
        titulo={`Editar: ${a.nome}`}
        acoes={
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/compras/agenda/${id}`} />}>
            <ArrowLeft data-icon="inline-start" />
            Voltar
          </Button>
        }
      />
      <section className="rounded-xl border bg-card p-5">
        <FormAgenda
          opcoes={opcoes}
          valores={{
            id: a.id,
            nome: a.nome,
            fabricantes: a.fabricantes,
            dias_semana: a.dias_semana,
            a_cada_semanas: a.a_cada_semanas,
            entrega_dias: a.entrega_dias,
            seguranca_dias: a.seguranca_dias,
            pedido_minimo: Number(a.pedido_minimo),
            comprador: a.comprador,
            observacao: a.observacao,
            ativo: a.ativo,
            inicio: a.inicio,
          }}
        />
      </section>
    </>
  );
}
