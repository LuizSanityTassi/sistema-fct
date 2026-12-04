import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Goal, MapPin, Plus, Search } from "lucide-react";
import { AvisoAtencao } from "@/components/form/campo";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { empresasDaLoja, localDaLoja, lojasPermitidas, metaDaLoja, resumoLojas, ultimasVisitas } from "@/lib/data/micromarketing";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { formatarData, formatarDataHora } from "@/lib/formatos";
import { chaveGoogleMapsServico } from "@/lib/integracoes/segredos";
import { ehEtapa, ehResultado, ETAPAS, formatarDistancia, lerMes, ORDEM_ETAPAS, RESULTADOS, type Etapa } from "@/lib/micromarketing/regras";
import { createAdminClient } from "@/lib/supabase/admin";
import { cn } from "cn";
import { BuscarGoogleForm, EmpresaForm, LocalLojaForm, MetaForm } from "../formularios";

export const metadata = { title: "Micromarketing da loja" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;

function Cartao({ rotulo, feito, meta, dica }: { rotulo: string; feito: number; meta?: number | null; dica?: string }) {
  const pct = meta ? Math.round((feito / meta) * 100) : null;
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="rotulo">{rotulo}</p>
      <p className="mt-1.5 numero-sm">
        {feito}
        {meta ? <span className="text-base font-normal text-muted-foreground"> / {meta}</span> : null}
      </p>
      {pct !== null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className={cn("h-full rounded-full", pct >= 100 ? "bg-emerald-600" : "bg-primary")} style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
      )}
      <p className="mt-1 text-xs text-muted-foreground">{pct !== null ? `${pct}% da meta` : (dica ?? "sem meta lançada")}</p>
    </div>
  );
}

/** Micromarketing de uma loja: marcar a loja no mapa, achar as empresas em volta, o funil e a meta do mês. */
export default async function MicromarketingLojaPage({ params, searchParams }: PageProps<"/micromarketing/[loja]">) {
  const [sessao, { loja: lojaId }, sp] = await Promise.all([exigirAcesso("/micromarketing"), params, searchParams]);
  if (!UUID.test(lojaId)) notFound();
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const hoje = hojeNoBrasil();
  const mesParam = get("mes") || undefined;
  const mes = lerMes(mesParam, hoje);
  const etapa: Etapa | null = ehEtapa(get("etapa")) ? (get("etapa") as Etapa) : null;
  const busca = get("busca").slice(0, 80);
  const retornos = get("retorno") === "1";

  const lojas = await lojasPermitidas();
  const loja = lojas.find((l) => l.id === lojaId);
  if (!loja) notFound();
  const [local, meta, resumo, empresas, ultimas, chave] = await Promise.all([
    localDaLoja(lojaId),
    metaDaLoja(lojaId, mes),
    resumoLojas(mes).then((m) => m.get(lojaId)),
    empresasDaLoja(lojaId, { etapa, busca }),
    ultimasVisitas(lojaId),
    (async () => {
      const admin = createAdminClient();
      return admin ? chaveGoogleMapsServico(admin).catch(() => null) : null;
    })(),
  ]);
  const temGoogle = !!chave;
  const podeMeta = ["admin", "marketing", "coordenador"].includes(sessao.papel);

  const emAberto = (e: { etapa: string }) => e.etapa !== "convenio" && e.etapa !== "sem_interesse";
  const vencido = (id: string) => {
    const p = ultimas.get(id)?.proximo;
    return !!p && p <= hoje;
  };
  const lista = retornos ? empresas.filter((e) => emAberto(e) && vencido(e.id)) : empresas;
  const qtdRetornos = empresas.filter((e) => emAberto(e) && vencido(e.id)).length;
  const qs = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams(Object.entries({ mes: mesParam ?? null, etapa, busca: busca || null, retorno: retornos ? "1" : null, ...extra }).filter((e): e is [string, string] => !!e[1]));
    const q = p.toString();
    return `/micromarketing/${lojaId}${q ? `?${q}` : ""}`;
  };
  const contagem: Record<Etapa, number> = {
    prospectar: resumo?.prospectar ?? 0,
    visitada: resumo?.visitada ?? 0,
    negociando: resumo?.negociando ?? 0,
    convenio: resumo?.convenio ?? 0,
    sem_interesse: resumo?.sem_interesse ?? 0,
  };
  const linkMapa = local ? `https://www.google.com/maps/search/?api=1&query=${local.lat},${local.lng}` : null;

  return (
    <>
      <PageHeader
        eyebrow="Micromarketing"
        titulo={`${loja.codigo} · ${loja.nome}`}
        descricao={[loja.endereco, loja.cidade].filter(Boolean).join(" · ") || undefined}
        acoes={
          lojas.length > 1 ? (
            <Button variant="outline" nativeButton={false} render={<Link href={`/micromarketing${mesParam ? `?mes=${mesParam}` : ""}`} />}>
              <ArrowLeft data-icon="inline-start" />
              Todas as lojas
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cartao rotulo={`Visitas em ${nomeMes(mes)}`} feito={resumo?.visitas_mes ?? 0} meta={meta?.visitas} />
        <Cartao rotulo={`Convênios em ${nomeMes(mes)}`} feito={resumo?.convenios_mes ?? 0} meta={meta?.convenios} />
        <Cartao rotulo="Empresas na lista" feito={resumo?.empresas ?? 0} dica={`${contagem.prospectar} ainda a visitar`} />
        <Link href={qs({ retorno: retornos ? null : "1", etapa: null })} className={cn("rounded-xl border bg-card p-4 transition-colors hover:bg-muted/40", retornos && "ring-2 ring-primary/20")}>
          <p className="rotulo">Retornos vencidos</p>
          <p className={cn("mt-1.5 numero-sm", qtdRetornos > 0 && "text-amber-700")}>{qtdRetornos}</p>
          <p className="mt-1 text-xs text-muted-foreground">“voltar em” até hoje {retornos ? "· mostrando" : "· ver"}</p>
        </Link>
      </div>

      <div className="mb-4 grid gap-4 xl:grid-cols-2">
        <Painel
          titulo="Local da loja"
          icone={MapPin}
          descricao={
            local ? (
              <>
                Marcada {local.origem === "gps" ? "pelo GPS" : "pelo endereço"} em {formatarDataHora(local.atualizado_em)} · raio de {formatarDistancia(local.raio_m)}
                {linkMapa && (
                  <>
                    {" · "}
                    <a href={linkMapa} target="_blank" rel="noopener noreferrer" className="underline">
                      ver no mapa
                    </a>
                  </>
                )}
              </>
            ) : (
              "Ainda não marcada. Estando na loja, use a localização do celular (mais certo); ou ache pelo endereço."
            )
          }
        >
          <div className="px-5 pb-5">
            <LocalLojaForm branchId={lojaId} temGoogle={temGoogle} raio={local?.raio_m ?? 1000} marcada={!!local} />
          </div>
        </Painel>

        <Painel titulo="Buscar empresas no Google" icone={Search} descricao="Procura no raio da loja e põe na lista as que ainda não estão (a lista não duplica).">
          <div className="px-5 pb-5">
            {!temGoogle ? (
              <AvisoAtencao
                mensagem={
                  sessao.papel === "admin"
                    ? "Falta a chave do Google Maps: cadastre em Configurações → Integrações → Google Maps."
                    : "A busca no Google ainda não está ligada (o administrador cadastra a chave). Dá para cadastrar as empresas à mão abaixo."
                }
              />
            ) : !local ? (
              <AvisoAtencao mensagem="Marque a loja no mapa primeiro: a busca é em volta dela." />
            ) : (
              <BuscarGoogleForm branchId={lojaId} />
            )}
          </div>
        </Painel>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href={qs({ etapa: null, retorno: null })} className={cn("rounded-lg border px-3 py-1.5 text-sm", !etapa && !retornos ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40")}>
          Todas <span className="tabular-nums opacity-75">{resumo?.empresas ?? 0}</span>
        </Link>
        {ORDEM_ETAPAS.map((k) => (
          <Link
            key={k}
            href={qs({ etapa: etapa === k ? null : k, retorno: null })}
            title={ETAPAS[k].dica}
            className={cn("rounded-lg border px-3 py-1.5 text-sm", etapa === k ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40")}
          >
            {ETAPAS[k].rotulo} <span className="tabular-nums opacity-75">{contagem[k]}</span>
          </Link>
        ))}
        <form method="get" className="ml-auto flex items-center gap-2">
          {mesParam && <input type="hidden" name="mes" value={mesParam} />}
          {etapa && <input type="hidden" name="etapa" value={etapa} />}
          <Input name="busca" defaultValue={busca} placeholder="nome, ramo, endereço, contato" className="w-64" />
          <Button type="submit" variant="outline">
            Buscar
          </Button>
        </form>
      </div>

      <section className="mb-4 rounded-xl border bg-card">
        {lista.length === 0 ? (
          <EstadoVazio
            icone={Building2}
            titulo={empresas.length || etapa || busca ? "Nenhuma empresa nesse filtro" : "Nenhuma empresa ainda"}
            descricao={empresas.length || etapa || busca ? "Mude o filtro." : "Busque no Google (acima) ou cadastre à mão (abaixo)."}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Empresa</TableHead>
                <TableHead className="text-right">Distância</TableHead>
                <TableHead>Etapa</TableHead>
                <TableHead className="hidden md:table-cell">Contato</TableHead>
                <TableHead className="hidden lg:table-cell">Última visita</TableHead>
                <TableHead className="hidden lg:table-cell">Voltar em</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lista.map((e) => {
                const u = ultimas.get(e.id);
                const et = ehEtapa(e.etapa) ? ETAPAS[e.etapa] : null;
                const atrasado = emAberto(e) && vencido(e.id);
                return (
                  <TableRow key={e.id}>
                    <TableCell className="min-w-56">
                      <Link href={`/micromarketing/empresa/${e.id}`} className="font-medium hover:underline">
                        {e.nome}
                      </Link>
                      <span className="block max-w-80 truncate text-[11px] text-muted-foreground" title={e.endereco}>
                        {[e.segmento, e.endereco].filter(Boolean).join(" · ") || "—"}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatarDistancia(e.distancia_m)}</TableCell>
                    <TableCell>{et ? <Status tom={et.tom}>{et.rotulo}</Status> : e.etapa}</TableCell>
                    <TableCell className="hidden md:table-cell">
                      {e.contato_nome || "—"}
                      {(e.contato_telefone || e.telefone) && <span className="block text-[11px] text-muted-foreground">{e.contato_telefone || e.telefone}</span>}
                    </TableCell>
                    <TableCell className="hidden tabular-nums lg:table-cell">
                      {u ? formatarData(u.data) : "—"}
                      {u && <span className="block text-[11px] text-muted-foreground">{ehResultado(u.resultado) ? RESULTADOS[u.resultado] : u.resultado}</span>}
                    </TableCell>
                    <TableCell className={cn("hidden tabular-nums lg:table-cell", atrasado && "font-medium text-amber-700")}>{u?.proximo ? formatarData(u.proximo) : "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      <div className="grid gap-4 xl:grid-cols-3">
        <Painel titulo="Cadastrar empresa à mão" icone={Plus} descricao="Para a empresa que o Google não achou. O CNPJ e o nome não repetem na mesma loja." className="xl:col-span-2">
          <div className="px-5 pb-5">
            <EmpresaForm
              branchId={lojaId}
              valores={{ nome: "", cnpj: "", segmento: "", endereco: "", telefone: "", site: "", funcionarios: null, contato_nome: "", contato_cargo: "", contato_telefone: "", contato_email: "", observacao: "" }}
            />
          </div>
        </Painel>
        <Painel titulo={`Meta de ${nomeMes(mes)}`} icone={Goal} descricao={podeMeta ? "Visitas e convênios que a loja deve fazer no mês." : "O coordenador ou o marketing lança a meta."}>
          <div className="px-5 pb-5">
            {podeMeta ? (
              <MetaForm key={mes} branchId={lojaId} mes={mes} visitas={meta?.visitas ?? null} convenios={meta?.convenios ?? null} />
            ) : (
              <p className="text-sm">{meta ? `${meta.visitas} visitas e ${meta.convenios} convênios.` : "Sem meta lançada para o mês."}</p>
            )}
          </div>
        </Painel>
      </div>
    </>
  );
}
