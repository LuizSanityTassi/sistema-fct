import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, ClipboardCheck, History, MapPin } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { exigirAcesso } from "@/lib/auth/session";
import { empresaComVisitas, lojasPermitidas } from "@/lib/data/micromarketing";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { formatarData, formatarDataHora } from "@/lib/formatos";
import { ehEtapa, ehResultado, ETAPAS, formatarCnpj, formatarDistancia, LONGE_DA_EMPRESA_M, RESULTADOS } from "@/lib/micromarketing/regras";
import { BotaoApagar, EmpresaForm, VisitaForm } from "../../formularios";

export const metadata = { title: "Empresa (micromarketing)" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Uma empresa do micromarketing: lançar a visita (foto, contato, GPS), o histórico e os dados. */
export default async function EmpresaMicromarketingPage({ params }: PageProps<"/micromarketing/empresa/[id]">) {
  const [, { id }] = await Promise.all([exigirAcesso("/micromarketing"), params]);
  if (!UUID.test(id)) notFound();
  const [dados, lojas] = await Promise.all([empresaComVisitas(id), lojasPermitidas()]);
  if (!dados) notFound();
  const { empresa: e, visitas } = dados;
  const loja = lojas.find((l) => l.id === e.branch_id);
  if (!loja) notFound();
  const hoje = hojeNoBrasil();
  const et = ehEtapa(e.etapa) ? ETAPAS[e.etapa] : null;
  const mapa = e.lat !== null && e.lng !== null ? `https://www.google.com/maps/search/?api=1&query=${e.lat},${e.lng}` : null;
  const proximo = visitas.find((v) => v.proximo_contato)?.proximo_contato ?? null;

  return (
    <>
      <PageHeader
        eyebrow={`Micromarketing · ${loja.codigo} ${loja.nome}`}
        titulo={e.nome}
        descricao={[e.segmento, e.endereco].filter(Boolean).join(" · ") || undefined}
        acoes={
          <Button variant="outline" nativeButton={false} render={<Link href={`/micromarketing/${e.branch_id}`} />}>
            <ArrowLeft data-icon="inline-start" />
            Empresas da loja
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-4 py-3 text-sm">
        {et && <Status tom={et.tom}>{et.rotulo}</Status>}
        <span>
          <span className="text-muted-foreground">Distância da loja:</span> {formatarDistancia(e.distancia_m)}
        </span>
        {e.cnpj && (
          <span>
            <span className="text-muted-foreground">CNPJ:</span> {formatarCnpj(e.cnpj)}
          </span>
        )}
        {(e.contato_nome || e.contato_telefone) && (
          <span>
            <span className="text-muted-foreground">Contato:</span> {[e.contato_nome, e.contato_cargo].filter(Boolean).join(", ")} {e.contato_telefone}
          </span>
        )}
        {e.convenio_em && (
          <span>
            <span className="text-muted-foreground">Convênio desde</span> {formatarData(e.convenio_em)}
          </span>
        )}
        {proximo && (
          <span className={proximo <= hoje && e.etapa !== "convenio" ? "font-medium text-amber-700" : undefined}>
            <span className="text-muted-foreground">Voltar em</span> {formatarData(proximo)}
          </span>
        )}
        <span className="text-muted-foreground">{e.origem === "google" ? "Achada no Google" : "Cadastrada à mão"}</span>
        {mapa && (
          <a href={mapa} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">
            <MapPin className="size-3.5" aria-hidden />
            ver no mapa
          </a>
        )}
      </div>

      <Painel titulo="Lançar visita" icone={ClipboardCheck} descricao="O GPS do celular é pego sozinho e fica guardado com a visita (para conferir que foi na empresa)." className="mb-4">
        <div className="px-5 pb-5">
          <VisitaForm empresaId={e.id} hoje={hoje} />
        </div>
      </Painel>

      <Painel titulo="Visitas" icone={History} descricao={visitas.length ? `${visitas.length} visita${visitas.length > 1 ? "s" : ""}, da mais nova para a mais antiga.` : undefined} className="mb-4">
        {visitas.length === 0 ? (
          <EstadoVazio compacto icone={History} titulo="Nenhuma visita ainda" descricao="Lance a primeira acima." />
        ) : (
          <ul className="divide-y border-t">
            {visitas.map((v) => {
              const longe = v.distancia_m !== null && v.distancia_m > LONGE_DA_EMPRESA_M;
              return (
                <li key={v.id} className="flex gap-3 px-5 py-3">
                  {v.fotoUrl ? (
                    <a href={v.fotoUrl} target="_blank" rel="noopener noreferrer" className="shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element -- link assinado do Storage, válido por 1 hora */}
                      <img src={v.fotoUrl} alt={`Foto da visita de ${formatarData(v.data)}`} className="size-20 rounded-lg border object-cover" loading="lazy" />
                    </a>
                  ) : (
                    <span className="flex size-20 shrink-0 items-center justify-center rounded-lg border border-dashed p-1 text-center text-[11px] text-muted-foreground">{v.foto_path ? "a foto não abriu agora" : "sem foto"}</span>
                  )}
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="flex flex-wrap items-center gap-x-2">
                      <span className="font-medium tabular-nums">{formatarData(v.data)}</span>
                      <span>{ehResultado(v.resultado) ? RESULTADOS[v.resultado] : v.resultado}</span>
                      {v.proximo_contato && <span className="text-xs text-muted-foreground">· voltar em {formatarData(v.proximo_contato)}</span>}
                    </p>
                    {(v.falou_com || v.telefone) && (
                      <p className="text-muted-foreground">
                        Falou com {v.falou_com || "—"}
                        {v.telefone && ` · ${v.telefone}`}
                      </p>
                    )}
                    {v.observacao && <p className="mt-0.5 whitespace-pre-line">{v.observacao}</p>}
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                      <span>
                        {v.user_nome || "—"} · {formatarDataHora(v.criado_em)}
                      </span>
                      {v.lat === null ? (
                        <span>sem GPS</span>
                      ) : v.distancia_m === null ? (
                        <span>GPS guardado (empresa sem posição)</span>
                      ) : (
                        <span className={longe ? "font-medium text-amber-700" : undefined}>
                          GPS a {formatarDistancia(v.distancia_m)} da empresa{longe ? " — conferir" : ""}
                        </span>
                      )}
                    </p>
                  </div>
                  <BotaoApagar tipo="visita" id={v.id} descricao={`${formatarData(v.data)} · ${ehResultado(v.resultado) ? RESULTADOS[v.resultado] : v.resultado}`} />
                </li>
              );
            })}
          </ul>
        )}
      </Painel>

      <Painel
        titulo="Dados da empresa"
        icone={Building2}
        descricao="Contato, ramo e etapa do funil. A etapa também anda sozinha com as visitas."
        acao={visitas.length === 0 ? <BotaoApagar tipo="empresa" id={e.id} descricao={e.nome} /> : undefined}
      >
        <div className="px-5 pb-5">
          <EmpresaForm
            branchId={e.branch_id}
            valores={{
              id: e.id,
              nome: e.nome,
              cnpj: formatarCnpj(e.cnpj),
              segmento: e.segmento,
              endereco: e.endereco,
              telefone: e.telefone,
              site: e.site,
              funcionarios: e.funcionarios,
              contato_nome: e.contato_nome,
              contato_cargo: e.contato_cargo,
              contato_telefone: e.contato_telefone,
              contato_email: e.contato_email,
              observacao: e.observacao,
              etapa: e.etapa,
            }}
          />
        </div>
      </Painel>
    </>
  );
}
