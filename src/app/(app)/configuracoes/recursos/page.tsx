import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { Aviso } from "@/components/layout/aviso";
import { PageHeader } from "@/components/layout/page-header";
import { Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { exigirAcesso } from "@/lib/auth/session";
import { FUNCAO_NAO_EXISTE } from "@/lib/data/consulta";
import { CHAVES_RECURSOS, ehRecurso, RECURSOS } from "@/lib/recursos";
import { createClient } from "@/lib/supabase/server";
import { mudarRecurso } from "./actions";

export const metadata = { title: "Recursos" };

export default async function RecursosPage() {
  await exigirAcesso("/configuracoes/recursos");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("recursos_ligados");
  const semMigracao = error?.code === FUNCAO_NAO_EXISTE;
  if (error && !semMigracao) throw error;
  const ligados = new Set((data ?? []).filter(ehRecurso));
  const areas = [...new Set(CHAVES_RECURSOS.map((r) => RECURSOS[r].area))];

  return (
    <>
      <PageHeader eyebrow="Administração" titulo="Recursos" descricao="O que já está pronto e espera uma decisão da empresa. Ligar vale para todos na hora; desligar volta ao que era, sem apagar nada." />
      {semMigracao && (
        <Aviso tom="atencao" className="mb-4">
          O banco ainda não tem a parte dos recursos (migração 0232). Enquanto ela não for aplicada, todos ficam desligados.
        </Aviso>
      )}
      <div className="space-y-6">
        {areas.map((area) => (
          <Painel key={area} titulo={area}>
            <ul className="divide-y border-t">
              {CHAVES_RECURSOS.filter((r) => RECURSOS[r].area === area).map((r) => {
                const d = RECURSOS[r];
                const ligado = ligados.has(r);
                return (
                  <li key={r} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
                    <div className="max-w-2xl text-sm">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {d.nome}
                        <Status tom={ligado ? "sucesso" : "neutro"}>{ligado ? "Ligado" : "Desligado"}</Status>
                      </p>
                      <p className="mt-1">{ligado ? d.ligado : d.desligado}</p>
                      <p className="mt-1 text-muted-foreground">
                        {ligado ? "Desligado: " : "Ligado: "}
                        {ligado ? d.desligado : d.ligado}
                      </p>
                      {!ligado && <p className="mt-1 text-muted-foreground">Antes de ligar: {d.antes}</p>}
                    </div>
                    {!semMigracao && (
                      <ConfirmarAcao
                        titulo={`${ligado ? "Desligar" : "Ligar"}: ${d.nome}`}
                        descricao={ligado ? d.desligado : d.ligado}
                        rotuloBotao={ligado ? "Desligar" : "Ligar"}
                        action={mudarRecurso}
                        campos={{ recurso: r, ligar: ligado ? "nao" : "sim" }}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </Painel>
        ))}
      </div>
    </>
  );
}
