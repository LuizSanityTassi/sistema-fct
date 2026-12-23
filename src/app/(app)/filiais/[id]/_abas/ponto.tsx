import Link from "next/link";
import { Aviso } from "@/components/layout/aviso";
import { Indicador } from "@/components/layout/painel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { criarLeitor } from "@/lib/data/consulta";
import { pontoDaFicha } from "@/lib/data/ficha-filial-abas";
import { rotuloMes } from "@/lib/data/ponto";
import { formatarDataHora, pluralizar } from "@/lib/formatos";
import { duracao, saldoTexto } from "@/lib/ponto/calculo";
import { Bloco } from "./bloco";

export async function AbaPonto({ filialId, decide }: { filialId: string; decide: boolean }) {
  const { ler } = criarLeitor("filial 360, ponto");
  const p = await ler("o ponto", () => pontoDaFicha(filialId, decide));
  const naFilial = (rota: string, extra: Record<string, string> = {}) => `${rota}?${new URLSearchParams({ filial: filialId, ...extra })}`;
  return (
    <>
      {p && (
        <>
          <section aria-label={`Ponto de ${rotuloMes(p.mes)}`} className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Indicador rotulo="Marcaram ponto no mês" valor={`${p.marcaram} de ${p.apuracoes.length}`} detalhe="pessoas no quadro da filial" />
            <Indicador rotulo="Dias com inconsistência" valor={p.inconsistencias} tomValor={p.inconsistencias ? "alerta" : undefined} href={naFilial("/ponto/filial")} />
            {p.ajustes !== null && <Indicador rotulo="Ajustes para decidir" valor={p.ajustes} tomValor={p.ajustes ? "atencao" : undefined} href={naFilial("/ponto/ajustes")} />}
            <Indicador rotulo="Saldo do mês até hoje" valor={saldoTexto(p.saldo)} detalhe={`${pluralizar(p.faltas, "falta", "faltas")} · ${duracao(p.extra)} de extra`} />
          </section>
          {p.previstosSemMarcar > 0 && (
            <Aviso tom="atencao" className="mb-4">
              {pluralizar(p.previstosSemMarcar, "pessoa tem jornada ou escala e não marcou", "pessoas têm jornada ou escala e não marcaram")} nenhum dia: cada dia previsto conta como falta e entra no saldo.
            </Aviso>
          )}
          <p className="mb-4 text-sm text-muted-foreground">
            {rotuloMes(p.anterior)}:{" "}
            {p.fechamento?.status === "fechado" ? `fechado em ${formatarDataHora(p.fechamento.fechado_em)}` : p.fechamento ? `reaberto em ${formatarDataHora(p.fechamento.reaberto_em)}` : "não fechado"}.{" "}
            <Link href={naFilial("/ponto/fechamento", { mes: p.anterior })} className="text-fct-tinta underline">
              Ver o fechamento
            </Link>
          </p>
        </>
      )}
      <Bloco
        titulo={p ? `Equipe em ${rotuloMes(p.mes)}` : "Equipe"}
        descricao="Do dia 1º até hoje, calculado na hora com as marcações."
        origem={{ href: naFilial("/ponto/filial"), texto: "Abrir ponto por filial" }}
        oque="o ponto desta filial"
        dados={p ? p.apuracoes : null}
        vazio="Nenhuma pessoa no ponto desta filial."
      >
        {(lista) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead className="hidden md:table-cell">Jornada</TableHead>
                <TableHead className="text-right">Faltas</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Inconsistências</TableHead>
                <TableHead className="text-right">Saldo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lista.map((a) => (
                <TableRow key={a.func.id}>
                  <TableCell className="font-medium">
                    <Link href={`/ponto/espelho?funcionario=${a.func.id}&mes=${p!.mes}`} className="hover:underline">
                      {a.func.nome}
                    </Link>
                  </TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{a.jornadaAtual ?? "sem jornada"}</TableCell>
                  <TableCell className="text-right tabular-nums">{a.totais.faltas}</TableCell>
                  <TableCell className={`hidden text-right tabular-nums sm:table-cell ${a.totais.inconsistencias ? "text-orange-700" : ""}`}>{a.totais.inconsistencias}</TableCell>
                  <TableCell className="text-right whitespace-nowrap tabular-nums">{saldoTexto(a.totais.saldo)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Bloco>
    </>
  );
}
