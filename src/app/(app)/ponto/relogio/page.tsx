import Link from "next/link";
import { Clock, Fingerprint, KeyRound, Link2, Maximize } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { AvisoFalhas } from "@/components/layout/aviso";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { criarLeitor, dados } from "@/lib/data/consulta";
import { lerUuid } from "@/lib/data/ponto";
import { estadoDoRecurso } from "@/lib/data/recursos";
import { formatarDataHora } from "@/lib/formatos";
import { createClient } from "@/lib/supabase/server";
import { origemDoSistema } from "@/lib/ti/qr";
import { CopiarLink, FormAcessoRelogio, FormLinkRelogio } from "./acessos-relogio";
import { conferirLeitor, desativarLinkRelogio, gerarLinkRelogio, revogarLeitor, salvarAcessoRelogio } from "./actions";
import { filiaisDoRelogio } from "./filiais";

export const metadata = { title: "Relógio da filial" };

const COMPUTADOR_ESPERA = (onde: string) => `Em ${onde}, um computador novo só ativa depois que o RH, a TI ou um administrador abre o relógio nele uma vez.`;

export default async function RelogioPage({
  searchParams,
}: PageProps<"/ponto/relogio">) {
  const [sessao, sp] = await Promise.all([
    exigirAcesso("/ponto/relogio"),
    searchParams,
  ]);
  const opcoes = await filiaisDoRelogio(sessao);
  const escolhida = lerUuid(sp.filial) ?? sessao.branchId ?? undefined;
  const filial =
    opcoes.find((u) => u.id === escolhida) ??
    (opcoes.length === 1 ? opcoes[0] : undefined);
  const admin = sessao.papel === "admin";

  // logins de relógio já criados (só o administrador vê e cria)
  let acessos: {
    id: string;
    email: string | null;
    ativo: boolean;
    ultimo_acesso: string | null;
    branch_id: string | null;
  }[] = [];
  let leitores: {
    id: string;
    branch_id: string;
    ativo: boolean;
    ativado_em: string | null;
    ultimo_uso: string | null;
    /** null = ninguém conferiu o computador; undefined = o banco ainda não guarda (antes da migração 0236) */
    conferido_em?: string | null;
  }[] = [];
  let links: { branch_id: string; token: string | null; criado_em: string; ultimo_uso: string | null; usos: number }[] = [];
  const { falhas, ler } = criarLeitor("ponto/relogio");
  let aprovar: Awaited<ReturnType<typeof estadoDoRecurso>> | null = null;
  if (admin) {
    const supabase = await createClient();
    const [dadosAcessos, dadosLeitores, dadosLinks, estadoAprovar] = await Promise.all([
      ler("os logins do relógio", () => dados(supabase.from("profiles").select("id, email, ativo, ultimo_acesso, branch_id").eq("papel", "relogio").order("email"))),
      ler("os leitores de digital", () => dados(supabase.rpc("ponto_leitores_lista"))),
      ler("os links do relógio", () => dados(supabase.from("relogio_links").select("branch_id, token, criado_em, ultimo_uso, usos").is("revogado_em", null))),
      ler("a regra de computador novo", () => estadoDoRecurso("ponto_aprovar_leitor")),
    ]);
    acessos = dadosAcessos ?? [];
    leitores = dadosLeitores ?? [];
    links = dadosLinks ?? [];
    aprovar = estadoAprovar;
  }
  const aConferir = leitores.filter((l) => l.ativo && l.conferido_em === null).length;
  const filialPorId = new Map(opcoes.map((u) => [u.id, u]));
  const comAcesso = new Set(acessos.map((a) => a.branch_id));
  const comLink = new Set(links.map((l) => l.branch_id));
  const origem = admin ? await origemDoSistema() : "";

  return (
    <>
      <PageHeader
        eyebrow="Ponto"
        titulo="Relógio da filial"
        descricao="O relógio abre em tela cheia, sem o menu do sistema: o funcionário só coloca o dedo ou digita a matrícula e o PIN. Para sair, pede a senha."
        acoes={
          opcoes.length > 1 && (
            <form method="get" className="flex max-w-full gap-2">
              <SelectNativo
                name="filial"
                defaultValue={filial?.id ?? ""}
                aria-label="Filial do relógio"
                className="w-64 min-w-0 shrink"
              >
                <option value="" disabled>
                  Escolha a filial…
                </option>
                {opcoes.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.codigo} — {u.nome}
                  </option>
                ))}
              </SelectNativo>
              <Button type="submit" variant="outline">
                Escolher
              </Button>
            </form>
          )
        }
      />
      <AvisoFalhas falhas={falhas} className="mb-6" />
      {filial ? (
        <Painel className="mb-6">
          <div className="flex flex-col items-start gap-4 px-5 py-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-fct-red/10 text-fct-red">
                <Clock className="size-6" aria-hidden />
              </span>
              <div>
                <p className="font-heading text-lg leading-tight">
                  {filial.codigo} {filial.nome}
                </p>
                <p className="text-sm text-muted-foreground">
                  Abra no computador ou tablet da loja e deixe ligado. Para sair
                  do relógio, digite a sua senha.
                </p>
              </div>
            </div>
            <Button
              size="lg"
              nativeButton={false}
              render={<Link href={`/relogio?filial=${filial.id}`} replace />}
            >
              <Maximize aria-hidden />
              Abrir relógio
            </Button>
          </div>
        </Painel>
      ) : (
        <Painel className="mb-6">
          <EstadoVazio
            icone={Clock}
            titulo="Escolha a filial do relógio"
            descricao="O relógio só registra o ponto de funcionários da filial escolhida."
          />
        </Painel>
      )}

      {admin && (
        <Painel
          className="mb-6"
          icone={Link2}
          titulo="Link do relógio de cada filial (sem senha)"
          descricao="Gere o link e abra no computador da loja: ele entra direto no relógio da filial, sem digitar senha, e não dá acesso a mais nada do sistema. O link não vence: vale até alguém gerar outro ou desativar, e fica aqui para copiar quando precisar. Deixe a página aberta (dá para salvar como favorito ou atalho). Para sair do relógio, um gestor digita o e-mail e a senha dele. Não abra o link no seu computador: ele troca o seu login pelo do relógio."
        >
          <FormLinkRelogio
            acao={gerarLinkRelogio}
            filiais={opcoes.map((u) => ({ id: u.id, codigo: u.codigo, nome: u.nome, temLink: comLink.has(u.id) }))}
          />
          {links.length > 0 && (
            <div className="border-t">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Filial</TableHead>
                    <TableHead>Link</TableHead>
                    <TableHead>Gerado em</TableHead>
                    <TableHead>Último uso</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {links.map((l) => {
                    const u = filialPorId.get(l.branch_id);
                    return (
                      <TableRow key={l.branch_id}>
                        <TableCell className="pl-5">
                          {u ? (
                            <>
                              <span className="font-mono">{u.codigo}</span> {u.nome}
                            </>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell>
                          {l.token ? <CopiarLink link={`${origem}/relogio/entrar/${l.token}`} /> : <span className="text-xs text-muted-foreground">gere de novo para ver</span>}
                        </TableCell>
                        <TableCell className="text-sm">{formatarDataHora(l.criado_em)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {l.ultimo_uso ? `${formatarDataHora(l.ultimo_uso)} (${l.usos}×)` : "nunca aberto"}
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          <ConfirmarAcao
                            titulo={`Desativar o link do relógio${u ? ` da ${u.codigo}` : ""}`}
                            descricao="O link para de funcionar e os computadores com o relógio aberto saem em até 1 hora. Para voltar, gere outro link e abra na loja."
                            rotuloBotao="Desativar e desconectar"
                            rotuloConfirmar="Desativar"
                            variant="ghost"
                            tamanho="xs"
                            action={desativarLinkRelogio}
                            campos={{ filial: l.branch_id }}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </Painel>
      )}

      {admin && (
        <Painel
          icone={KeyRound}
          titulo="Login do relógio de cada filial"
          descricao="Mais seguro que abrir o relógio com o login do gerente: este login só abre o relógio da filial e, mesmo que alguém saia da tela, não vê nada do sistema. Na loja, entre uma vez com ele e o aparelho fica no relógio."
        >
          <FormAcessoRelogio
            acao={salvarAcessoRelogio}
            filiais={opcoes.map((u) => ({
              id: u.id,
              codigo: u.codigo,
              nome: u.nome,
              temAcesso: comAcesso.has(u.id),
            }))}
          />
          {acessos.length > 0 && (
            <div className="border-t">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Filial</TableHead>
                    <TableHead>Login</TableHead>
                    <TableHead>Último uso</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {acessos.map((a) => {
                    const u = a.branch_id
                      ? filialPorId.get(a.branch_id)
                      : undefined;
                    return (
                      <TableRow key={a.id}>
                        <TableCell className="pl-5">
                          {u ? (
                            <>
                              <span className="font-mono">{u.codigo}</span>{" "}
                              {u.nome}
                            </>
                          ) : (
                            "—"
                          )}
                          {!a.ativo && (
                            <span className="ml-2 text-xs text-muted-foreground">
                              (desativado)
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {a.email}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {a.ultimo_acesso
                            ? formatarDataHora(a.ultimo_acesso)
                            : "nunca"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </Painel>
      )}

      {admin && (
        <Painel
          id="leitores"
          className="mt-6"
          icone={Fingerprint}
          titulo="Leitor de digital de cada filial"
          descricao={`Instale o programa do leitor no computador da loja e abra o relógio: o leitor se ativa sozinho. A pessoa só coloca o dedo; a matrícula com o PIN fica de reserva. ${
            aprovar?.situacao === "ligado"
              ? COMPUTADOR_ESPERA("filial que já tem leitor")
              : aprovar?.situacao === "teste"
                ? `${COMPUTADOR_ESPERA(`filial em teste (${aprovar.filiais.map((f) => filialPorId.get(f)?.codigo ?? "?").join(", ")})`)} Nas outras, ele ativa sozinho: confira se é mesmo da filial.`
                : aprovar
                  ? "Um computador novo também ativa sozinho: confira se ele é mesmo da filial e desative o que não reconhecer."
                  : ""
          }`}
        >
          {aConferir > 0 && (
            <p className="border-t bg-amber-50 px-5 py-2.5 text-sm text-amber-900">
              {aConferir === 1 ? "1 computador ativado sem ninguém conferir." : `${aConferir} computadores ativados sem ninguém conferir.`} Confirme com a loja que é dela ou desative.
            </p>
          )}
          {leitores.length > 0 && (
            <div className="border-t">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Filial</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead>Último uso</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leitores.map((l) => {
                    const u = filialPorId.get(l.branch_id);
                    return (
                      <TableRow key={l.id}>
                        <TableCell className="pl-5">
                          {u ? (
                            <>
                              <span className="font-mono">{u.codigo}</span>{" "}
                              {u.nome}
                            </>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="text-sm">
                          {l.ativo
                            ? `Ativo desde ${formatarDataHora(l.ativado_em ?? "")}`
                            : "Desativado"}
                          {l.ativo && l.conferido_em === null && (
                            <Status tom="atencao" className="ml-2">
                              a conferir
                            </Status>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {l.ultimo_uso
                            ? formatarDataHora(l.ultimo_uso)
                            : "nunca"}
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          {l.ativo && (
                            <div className="flex justify-end gap-1">
                              {l.conferido_em === null && (
                                <ConfirmarAcao
                                  titulo="Este computador é da filial?"
                                  descricao={`Confirme com a loja${u ? ` ${u.codigo} ${u.nome}` : ""} que o relógio foi aberto nesse computador em ${formatarDataHora(l.ativado_em ?? "")}. Quem ativa um leitor consegue registrar ponto pela digital da filial.`}
                                  rotuloBotao="Conferir"
                                  rotuloConfirmar="É da filial"
                                  tamanho="xs"
                                  action={conferirLeitor}
                                  campos={{ leitor: l.id }}
                                />
                              )}
                              <ConfirmarAcao
                                titulo="Desativar o leitor deste computador"
                                descricao="O relógio dele volta a aceitar só a matrícula com o PIN. Para usar o dedo de novo, um administrador, o RH ou a TI abre o relógio nesse computador."
                                rotuloBotao="Desativar"
                                variant="ghost"
                                tamanho="xs"
                                action={revogarLeitor}
                                campos={{ leitor: l.id }}
                              />
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </Painel>
      )}
    </>
  );
}
