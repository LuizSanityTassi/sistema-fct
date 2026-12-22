import { notFound, redirect } from "next/navigation";
import { Aviso } from "@/components/layout/aviso";
import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { listarUnidadesParaSelecao } from "@/lib/data/funcionarios";
import { administraPonto, listarJornadas } from "@/lib/data/ponto";
import { alcanceDaJornada, avisoSeAlcancaFechado } from "@/lib/data/ponto-fechados";
import { salvarJornada } from "../actions";
import { JornadaForm } from "../jornada-form";

export const metadata = { title: "Editar jornada" };

export default async function EditarJornadaPage({ params }: PageProps<"/ponto/jornadas/[id]">) {
  const [sessao, { id }] = await Promise.all([exigirAcesso("/ponto/jornadas"), params]);
  if (!administraPonto(sessao)) redirect("/ponto/jornadas");
  const [jornadas, unidades] = await Promise.all([listarJornadas(), listarUnidadesParaSelecao()]);
  const j = jornadas.find((x) => x.id === id);
  if (!j) notFound();
  const aviso = await avisoSeAlcancaFechado(await alcanceDaJornada(j.id));
  return (
    <>
      <PageHeader eyebrow="Ponto · jornada" titulo={j.nome} descricao="Alterar horários, tolerância e onde a jornada vale." />
      {aviso && (
        <Aviso tom="atencao" className="mb-4" titulo="Mudar esta jornada mexe em mês que já foi fechado">
          {aviso}
        </Aviso>
      )}
      <JornadaForm action={salvarJornada.bind(null, j.id)} inicial={j} filiais={unidades.filter((u) => u.ativo || u.id === j.branch_id)} />
    </>
  );
}
