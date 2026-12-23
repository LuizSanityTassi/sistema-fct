import Link from "next/link";
import { Aviso, AvisoFalhas } from "@/components/layout/aviso";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { criarLeitor } from "@/lib/data/consulta";
import { historicoDaRotina, lerSaude, listarIncidentes, type Incidente } from "@/lib/data/saude-integracoes";
import { formatarDataHora } from "@/lib/formatos";
import { AREA_ROTULO, duracao, ehEstado, ESTADOS, type EstadoIntegracao, type Integracao } from "@/lib/integracoes/saude";
import { ehRotina, ROTINAS } from "@/lib/robos/rotinas";
import { createClient } from "@/lib/supabase/server";
import type { Tom } from "@/lib/tons";

export const metadata = { title: "Saúde das integrações" };

const SITUACAO: Record<string, { rotulo: string; tom: Tom }> = {
  ok: { rotulo: "Certo", tom: "sucesso" },
  parcial: { rotulo: "Parcial", tom: "atencao" },
  erro: { rotulo: "Erro", tom: "perigo" },
  pulada: { rotulo: "Nada a fazer", tom: "neutro" },
  rodando: { rotulo: "Rodando", tom: "info" },
};
/** O que precisa de gente vem primeiro. */
const ORDEM: EstadoIntegracao[] = ["indisponivel", "falha", "dados_desatualizados", "execucao_parcial", "desconhecida", "aguardando_dados", "processando", "funcionando", "desativada"];

const Selo = ({ estado }: { estado: string }) => (ehEstado(estado) ? <Status tom={ESTADOS[estado].tom}>{ESTADOS[estado].rotulo}</Status> : <Status>{estado}</Status>);

function Dado({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="text-sm tabular-nums">{children}</dd>
    </div>
  );
}

function CartaoIntegracao({ i, agora }: { i: Integracao; agora: Date }) {
  const quando = (iso: string | null) => (iso ? `${formatarDataHora(iso)} (há ${duracao(iso, agora)})` : "Sem registro");
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold">{i.nome}</h3>
        <Selo estado={i.estado} />
      </div>
      <p className="mt-1 text-sm break-words">{i.motivo}</p>
      {i.orientacao && <p className="mt-1 text-sm text-muted-foreground">O que fazer: {i.orientacao}</p>}
      <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
        {i.rotina ? (
          <>
            <Dado rotulo="Última tentativa">{quando(i.ultimaTentativa)}</Dado>
            <Dado rotulo="Última rodada certa">{quando(i.ultimoSucesso)}</Dado>
            <Dado rotulo="Próxima rodada">{i.proxima ? formatarDataHora(i.proxima) : "Sem previsão"}</Dado>
            <Dado rotulo="Rodadas em 7 dias">
              {i.rodadas7d}
              {i.falhas7d ? `, ${i.falhas7d} com erro` : ""}
            </Dado>
            <Dado rotulo="Registros na última rodada">{i.registros ? `${i.registros.processados} certos, ${i.registros.erros} com erro` : "Este robô não informa"}</Dado>
          </>
        ) : (
          <Dado rotulo={i.sistema === "WhatsApp" ? "Último contato" : "Último contato do agente"}>{quando(i.ultimoContato)}</Dado>
        )}
        {(i.ultimoDado || !i.rotina) && i.id !== "agente-itau" && i.id !== "whatsapp" && <Dado rotulo="Último dado recebido">{quando(i.ultimoDado)}</Dado>}
        <Dado rotulo="Quando roda">{i.quando}</Dado>
        <Dado rotulo="Responsável">{AREA_ROTULO[i.area]}</Dado>
        {i.empresa && <Dado rotulo="Empresa">{i.empresa}</Dado>}
      </dl>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <Link href={i.tela} className="underline underline-offset-2">Abrir a tela</Link>
        {i.rotina && <Link href={`/configuracoes/saude?rotina=${i.rotina}#historico`} className="underline underline-offset-2">Ver histórico</Link>}
      </p>
    </li>
  );
}

function TabelaIncidentes({ linhas, agora }: { linhas: Incidente[]; agora: Date }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Integração</TableHead>
          <TableHead>Situação</TableHead>
          <TableHead>Motivo</TableHead>
          <TableHead>Abriu em</TableHead>
          <TableHead>Duração</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {linhas.map((l) => (
          <TableRow key={l.id}>
            <TableCell className="font-medium">{l.nome}</TableCell>
            <TableCell>{l.normalizado_em ? <Status tom="sucesso">Resolvido</Status> : <Selo estado={l.estado} />}</TableCell>
            <TableCell className="min-w-64 whitespace-normal">{l.motivo}</TableCell>
            <TableCell className="tabular-nums">{formatarDataHora(l.aberto_em)}</TableCell>
            <TableCell className="tabular-nums">{duracao(l.aberto_em, l.normalizado_em ? new Date(l.normalizado_em) : agora)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default async function SaudePage({ searchParams }: { searchParams: Promise<{ rotina?: string | string[] }> }) {
  await exigirAcesso("/configuracoes/saude");
  const { rotina: pedida } = await searchParams;
  const rotina = ehRotina(pedida) ? pedida : null;
  const supabase = await createClient();
  const agora = new Date();
  const { falhas, ler } = criarLeitor("saude");
  const [integracoes, incidentes, historico] = await Promise.all([
    ler("a situação das integrações", () => lerSaude(supabase, agora)),
    ler("os incidentes", () => listarIncidentes(supabase)),
    rotina ? ler("o histórico do robô", () => historicoDaRotina(supabase, rotina)) : null,
  ]);
  const contagem = ORDEM.map((e) => ({ e, n: integracoes?.filter((i) => i.estado === e).length ?? 0 })).filter((x) => x.n);
  const ordenadas = integracoes?.toSorted((a, b) => ORDEM.indexOf(a.estado) - ORDEM.indexOf(b.estado) || a.nome.localeCompare(b.nome, "pt-BR"));

  return (
    <>
      <PageHeader eyebrow="Administração" titulo="Saúde das integrações" descricao="O que está chegando de fora, o que parou e o que fazer. Robô que terminou sem erro só aparece funcionando se o dado chegou." />
      <AvisoFalhas falhas={falhas} className="mb-4" />

      {contagem.length > 0 && (
        <p className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          {contagem.map(({ e, n }) => (
            <span key={e} className="inline-flex items-center gap-1.5"><Selo estado={e} /> <span className="tabular-nums">{n}</span></span>
          ))}
          <span className="text-muted-foreground">Conferido agora, {formatarDataHora(agora.toISOString())}</span>
        </p>
      )}

      <div className="space-y-6">
        {incidentes && (
          <Painel id="incidentes" titulo={`Problemas em aberto (${incidentes.abertos.length})`} descricao="Cada problema aparece uma vez, do começo ao fim. A conferência é feita a cada 30 minutos, das 7h às 20h30.">
            {incidentes.abertos.length ? <TabelaIncidentes linhas={incidentes.abertos} agora={agora} /> : <EstadoVazio compacto titulo="Nenhum problema registrado" descricao="Na última conferência automática." />}
          </Painel>
        )}

        {rotina && historico && (
          <Painel id="historico" titulo={`Histórico: ${ROTINAS[rotina].nome}`} descricao="As 20 rodadas mais recentes.">
            {historico.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Começou</TableHead>
                    <TableHead>Resultado</TableHead>
                    <TableHead>Resumo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historico.map((h) => (
                    <TableRow key={h.id}>
                      <TableCell className="tabular-nums">{formatarDataHora(h.iniciada_em)}</TableCell>
                      <TableCell><Status tom={SITUACAO[h.situacao]?.tom ?? "neutro"}>{SITUACAO[h.situacao]?.rotulo ?? h.situacao}</Status></TableCell>
                      <TableCell className="min-w-64 whitespace-normal">{h.resumo ?? "Sem resumo"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EstadoVazio compacto titulo="Nenhuma rodada registrada" />
            )}
          </Painel>
        )}

        {ordenadas ? (
          <Painel titulo="Todas as integrações">
            <ul className="divide-y border-t">{ordenadas.map((i) => <CartaoIntegracao key={i.id} i={i} agora={agora} />)}</ul>
          </Painel>
        ) : (
          <Aviso tom="perigo" titulo="Não consegui conferir as integrações">Isto não quer dizer que elas pararam: a consulta é que falhou.</Aviso>
        )}

        {incidentes && incidentes.encerrados.length > 0 && (
          <Painel titulo="Resolvidos há pouco" descricao="Os 20 mais recentes.">
            <TabelaIncidentes linhas={incidentes.encerrados} agora={agora} />
          </Painel>
        )}
      </div>
    </>
  );
}
