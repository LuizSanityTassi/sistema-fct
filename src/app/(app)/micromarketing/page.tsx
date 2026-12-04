import Link from "next/link";
import { redirect } from "next/navigation";
import { MapPinned } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { lojasPermitidas, resumoLojas } from "@/lib/data/micromarketing";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { formatarData } from "@/lib/formatos";
import { lerMes } from "@/lib/micromarketing/regras";
import { cn } from "cn";

export const metadata = { title: "Micromarketing" };

function Meta({ feito, meta }: { feito: number; meta: number | null }) {
  if (!meta) return <span className="tabular-nums">{feito}</span>;
  const pct = Math.round((feito / meta) * 100);
  return (
    <span className="tabular-nums">
      {feito} <span className="text-muted-foreground">/ {meta}</span>
      <span className={cn("block text-[11px]", pct >= 100 ? "font-medium text-emerald-700" : "text-muted-foreground")}>{pct}% da meta</span>
    </span>
  );
}

/** Micromarketing da rede (ideia da NGV): empresas em volta de cada loja, visitas e convênios fechados contra a meta. */
export default async function MicromarketingPage({ searchParams }: PageProps<"/micromarketing">) {
  const [, sp] = await Promise.all([exigirAcesso("/micromarketing"), searchParams]);
  const hoje = hojeNoBrasil();
  const mesParam = typeof sp.mes === "string" ? sp.mes : undefined;
  const mes = lerMes(mesParam, hoje);
  const regional = typeof sp.regional === "string" ? sp.regional : "";
  const lojas = await lojasPermitidas();
  if (lojas.length === 1) redirect(`/micromarketing/${lojas[0].id}${mesParam ? `?mes=${mesParam}` : ""}`);
  const resumo = await resumoLojas(mes);

  const regionais = [...new Set(lojas.map((l) => l.regional).filter((r): r is string => !!r))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const lista = lojas.filter((l) => !regional || l.regional === regional);
  const soma = (f: (r: NonNullable<ReturnType<typeof resumo.get>>) => number) => lista.reduce((t, l) => t + (resumo.get(l.id) ? f(resumo.get(l.id)!) : 0), 0);
  const visitas = soma((r) => r.visitas_mes);
  const metaVisitas = soma((r) => r.meta_visitas ?? 0);
  const convenios = soma((r) => r.convenios_mes);
  const metaConvenios = soma((r) => r.meta_convenios ?? 0);
  const semLocal = lista.filter((l) => !resumo.get(l.id)?.tem_local).length;
  const cartoes = [
    { rotulo: "Empresas na lista", valor: String(soma((r) => r.empresas)), dica: `${soma((r) => r.prospectar)} ainda a visitar` },
    { rotulo: "Visitas no mês", valor: metaVisitas ? `${visitas} / ${metaVisitas}` : String(visitas), dica: metaVisitas ? `${Math.round((visitas / metaVisitas) * 100)}% da meta` : "sem meta lançada" },
    { rotulo: "Convênios no mês", valor: metaConvenios ? `${convenios} / ${metaConvenios}` : String(convenios), dica: `${soma((r) => r.convenio)} convênios no total` },
    { rotulo: "Lojas sem local marcado", valor: String(semLocal), dica: semLocal ? "marque para buscar as empresas" : "todas marcadas" },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Comercial"
        titulo="Micromarketing"
        descricao="As empresas em volta de cada loja (achadas no Google, no raio da loja), as visitas com foto, contato e GPS, e o funil até o convênio. A meta é de visitas e de convênios no mês."
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cartoes.map((c) => (
          <div key={c.rotulo} className="rounded-xl border bg-card p-4">
            <p className="rotulo">{c.rotulo}</p>
            <p className="mt-1.5 numero-sm">{c.valor}</p>
            <p className="text-xs text-muted-foreground">{c.dica}</p>
          </div>
        ))}
      </div>

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Mês</span>
          <Input name="mes" type="month" defaultValue={mes.slice(0, 7)} className="w-44" />
        </label>
        {regionais.length > 1 && (
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Regional</span>
            <SelectNativo name="regional" defaultValue={regional} className="w-44">
              <option value="">Todas</option>
              {regionais.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </SelectNativo>
          </label>
        )}
        <Button type="submit" variant="outline">
          Ver
        </Button>
      </form>

      <section className="rounded-xl border bg-card">
        {lista.length === 0 ? (
          <EstadoVazio icone={MapPinned} titulo="Nenhuma loja" descricao="Você não tem loja liberada no micromarketing." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Loja</TableHead>
                <TableHead className="text-right">Empresas</TableHead>
                <TableHead className="hidden text-right md:table-cell">A visitar</TableHead>
                <TableHead className="hidden text-right md:table-cell">Negociando</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Convênios</TableHead>
                <TableHead className="text-right">Visitas no mês</TableHead>
                <TableHead className="text-right">Convênios no mês</TableHead>
                <TableHead className="hidden xl:table-cell">Última visita</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lista.map((l) => {
                const r = resumo.get(l.id);
                const href = `/micromarketing/${l.id}${mesParam ? `?mes=${mesParam}` : ""}`;
                return (
                  <TableRow key={l.id}>
                    <TableCell className="min-w-48">
                      <Link href={href} className="font-medium hover:underline">
                        {l.codigo} · {l.nome}
                      </Link>
                      <span className="block text-[11px] text-muted-foreground">
                        {[l.regional, l.cidade].filter(Boolean).join(" · ")}
                        {!r?.tem_local && (
                          <Status tom="atencao" className="ml-1.5 h-4 px-1.5 text-[10px]">
                            sem local
                          </Status>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r?.empresas ?? 0}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{r?.prospectar ?? 0}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{r?.negociando ?? 0}</TableCell>
                    <TableCell className="hidden text-right tabular-nums lg:table-cell">{r?.convenio ?? 0}</TableCell>
                    <TableCell className="text-right">
                      <Meta feito={r?.visitas_mes ?? 0} meta={r?.meta_visitas ?? null} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Meta feito={r?.convenios_mes ?? 0} meta={r?.meta_convenios ?? null} />
                    </TableCell>
                    <TableCell className="hidden tabular-nums xl:table-cell">{r?.ultima_visita ? formatarData(r.ultima_visita) : "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
    </>
  );
}
