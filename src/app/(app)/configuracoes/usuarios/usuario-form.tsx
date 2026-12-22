"use client";

import Link from "next/link";
import * as React from "react";
import { useActionState } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MODULOS_BLOQUEAVEIS, PAPEL_TELAS_ESCOLHIDAS, TELAS_ESCOLHIVEIS } from "@/lib/nav";
import { cuidaDaLoja, ehCargoAdmin, PAPEIS, PAPEL_LABEL, temPoderesDeAdmin, type AppRole } from "@/lib/roles";
import type { FichaParaVinculo } from "@/lib/data/usuarios";
import type { EstadoUsuario } from "./actions";

export type OpcaoUnidade = { id: string; codigo: string; nome: string; ativo: boolean; grupo: string };
export type OpcaoFuncionario = { id: string; rotulo: string };

type Props = {
  action: (prev: EstadoUsuario, fd: FormData) => Promise<EstadoUsuario>;
  unidades: OpcaoUnidade[];
  /** Regionais das lojas (para o coordenador de vendas). */
  regionais?: string[];
  modo: "convite" | "edicao";
  valores: {
    email?: string | null;
    nome?: string | null;
    papel?: AppRole | null;
    branch_id?: string | null;
    ativo?: boolean;
    filiaisAdicionais?: string[];
    respondeDenuncias?: boolean;
    employee_id?: string | null;
    regional?: string | null;
    adminSistema?: boolean;
    equipeManutencao?: boolean;
    modulosBloqueados?: string[];
    /** telas liberadas para a pessoa (acesso_telas); no Diretor de Compras é tudo o que ele vê */
    telas?: string[];
  };
  funcionarios?: OpcaoFuncionario[];
  /** Fichas do RH sem login ligado: no convite, o campo Nome busca nelas. */
  fichas?: FichaParaVinculo[];
  ehProprioUsuario?: boolean;
};

const DESCRICAO_PAPEL: Record<AppRole, string> = {
  admin: "Tudo: cadastros, usuários, permissões, auditoria.",
  diretor_geral: "Os mesmos poderes do Administrador. As anotações do fluxo de caixa chegam para ele nas pendências.",
  diretor_comercial: "Os mesmos poderes do Administrador, com o cargo de Diretor Comercial.",
  coordenadora_financeira: "Os mesmos poderes do Administrador, com o cargo de Coordenadora Financeira.",
  coordenadora_rh_dp: "Os mesmos poderes do Administrador, com o cargo de Coordenadora RH/DP.",
  consultoria: "Os mesmos poderes do Administrador, com o cargo de Consultoria.",
  coordenadora_marketing: "Os mesmos poderes do Administrador, com o cargo de Coordenadora Marketing.",
  rh: "Funcionários, documentos, ASO, folha e salários de todas as unidades.",
  ti: "Chamados (menos os de RH), unidades e módulo de TI.",
  financeiro: "Financeiro completo (lançamentos, categorias, fechamento), chamados de financeiro e relatórios.",
  contador: "Financeiro de todas as unidades (lança, importa e classifica; não exclui nem fecha mês).",
  coordenador: "Indicadores do financeiro, chamados e quebras de caixa de TODAS as lojas da regional dele (quebras só para ver; não vê funcionários nem salários).",
  gerente: "Funcionários, chamados e quebras de caixa da unidade principal e das outras filiais marcadas abaixo (sem salários).",
  lider_loja: "Um nível abaixo do gerente, com as mesmas permissões: funcionários, chamados e quebras de caixa da unidade principal e das outras filiais marcadas abaixo (sem salários).",
  manutencao: "Atende os chamados de Manutenções (todas as lojas) e abre os próprios.",
  compras: "Atende os chamados de compras e estoque (avarias, notas, inventário, vencidos) de todas as lojas.",
  diretor_compras: "Vê só as telas que você marcar abaixo, de todas as lojas, sem poder alterar nada (só consulta).",
  marketing: "Atende as Solicitações de Marketing de todas as lojas.",
  usuario: "Abre e acompanha os próprios chamados.",
  relogio: "Só o relógio de ponto da filial (matrícula e PIN). Crie em Ponto Eletrônico → Relógio da filial.",
};

/** Na lista de papéis, os que podem tudo ficam separados e por último: um clique errado no topo não cria administrador. */
const GRUPOS_PAPEL = [
  { titulo: "Acesso conforme o papel", papeis: PAPEIS.filter((p) => !temPoderesDeAdmin(p, false)) },
  { titulo: "Todos os poderes de administrador", papeis: PAPEIS.filter((p) => temPoderesDeAdmin(p, false)) },
];

const MAX_SUGESTOES = 8;
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Nome do convite com busca na ficha do RH: a partir de 2 letras sugere fichas (sem acento e sem diferença de
 * maiúscula). Escolher uma liga o usuário à ficha (employee_id) e põe o nome dela; editar o texto depois desfaz o
 * vínculo. Sem escolha, o nome fica como texto livre, sem vínculo.
 */
function NomeComFicha({ fichas, erro, valorInicial }: { fichas: FichaParaVinculo[]; erro?: string; valorInicial: string }) {
  const [texto, setTexto] = React.useState(valorInicial);
  const [fichaId, setFichaId] = React.useState("");
  const [aberta, setAberta] = React.useState(false);
  const [ativa, setAtiva] = React.useState(0);
  const idLista = React.useId();
  const indexadas = React.useMemo(() => fichas.map((f) => ({ ...f, chave: semAcento(f.nome) })), [fichas]);
  const termo = semAcento(texto.trim());
  const sugestoes = !fichaId && termo.length >= 2 ? indexadas.filter((f) => f.chave.includes(termo)).slice(0, MAX_SUGESTOES) : [];
  const mostrar = aberta && sugestoes.length > 0;
  const escolhida = fichaId ? fichas.find((f) => f.id === fichaId) : undefined;
  const detalhe = (f: FichaParaVinculo) => [f.matricula && `Mat. ${f.matricula}`, f.filial && `Filial ${f.filial}`, f.cargo].filter(Boolean).join(" · ");

  const escolher = (f: FichaParaVinculo) => {
    setTexto(f.nome);
    setFichaId(f.id);
    setAberta(false);
  };

  const teclas = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      if (mostrar) e.preventDefault();
      setAberta(false);
      return;
    }
    if (!sugestoes.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!aberta) {
        setAberta(true);
        setAtiva(0);
        return;
      }
      setAtiva((i) => (e.key === "ArrowDown" ? (i + 1) % sugestoes.length : (i - 1 + sugestoes.length) % sugestoes.length));
    } else if (e.key === "Enter" && mostrar) {
      // Enter na lista escolhe a sugestão em vez de enviar o convite
      e.preventDefault();
      escolher(sugestoes[Math.min(ativa, sugestoes.length - 1)]);
    }
  };

  const dica = escolhida
    ? `Ligado à ficha do RH${detalhe(escolhida) ? ` (${detalhe(escolhida)})` : ""}. Se editar o nome, o vínculo é desfeito.`
    : "Digite 2 letras ou mais para buscar na ficha do RH. Sem escolher, o usuário fica sem vínculo.";

  return (
    <Campo id="nome" label="Nome" obrigatorio erro={erro} dica={dica}>
      <div className="relative">
        <Input
          id="nome"
          name="nome"
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            setFichaId("");
            setAberta(true);
            setAtiva(0);
          }}
          onFocus={() => setAberta(true)}
          onBlur={() => setAberta(false)}
          onKeyDown={teclas}
          maxLength={fichaId ? 120 : 80}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={mostrar}
          aria-controls={idLista}
          aria-activedescendant={mostrar ? `${idLista}-${Math.min(ativa, sugestoes.length - 1)}` : undefined}
          aria-invalid={!!erro}
        />
        <input type="hidden" name="employee_id" value={fichaId} />
        {mostrar && (
          <ul id={idLista} role="listbox" aria-label="Fichas do RH" className="absolute inset-x-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-lg border bg-popover p-1 shadow-md">
            {sugestoes.map((f, i) => (
              <li
                key={f.id}
                id={`${idLista}-${i}`}
                role="option"
                aria-selected={i === ativa}
                // mousedown (antes do blur do campo) para o clique não perder a lista
                onMouseDown={(e) => {
                  e.preventDefault();
                  escolher(f);
                }}
                onMouseEnter={() => setAtiva(i)}
                className={`cursor-pointer rounded-md px-2.5 py-1.5 text-sm ${i === ativa ? "bg-accent text-accent-foreground" : ""}`}
              >
                <span className="block font-medium">{f.nome}</span>
                {detalhe(f) && <span className="block text-xs text-muted-foreground">{detalhe(f)}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Campo>
  );
}

export function UsuarioForm({ action, unidades, regionais = [], modo, valores, ehProprioUsuario, funcionarios, fichas }: Props) {
  const [estado, formAction] = useActionState(action, {});
  const erro = (c: string) => estado.erros?.[c];
  const [papel, setPapel] = React.useState<AppRole>(valores.papel ?? "usuario");
  const [adminSistema, setAdminSistema] = React.useState(!ehCargoAdmin(valores.papel) && (valores.adminSistema ?? false));
  const ganhaPoderes = temPoderesDeAdmin(papel, adminSistema) && !temPoderesDeAdmin(valores.papel ?? "usuario", valores.adminSistema ?? false);
  // no próprio usuário, trocar de cargo mantém os poderes de administrador (senão a pessoa se trancaria para fora)
  const travarAdminSistema = !!ehProprioUsuario && papel !== "admin" && !ehCargoAdmin(papel);
  const grupos = new Map<string, OpcaoUnidade[]>();
  for (const u of unidades) grupos.set(u.grupo, [...(grupos.get(u.grupo) ?? []), u]);
  const porFilial = cuidaDaLoja(papel) || papel === "usuario";
  const selecionadas = new Set(valores.filiaisAdicionais ?? []);
  const telasEscolhidas = papel === PAPEL_TELAS_ESCOLHIDAS;
  const [telas, setTelas] = React.useState<Set<string>>(() => new Set(valores.telas ?? []));
  const marcarTelas = (rotas: string[], ligar: boolean) =>
    setTelas((atual) => {
      const novo = new Set(atual);
      for (const r of rotas) if (ligar) novo.add(r);
      else novo.delete(r);
      return novo;
    });

  return (
    <Formulario estado={estado} action={formAction} noValidate className="space-y-6">
      <ErroFormulario mensagem={estado.erro} />
      <section className="rounded-xl border bg-card p-5">
        <h2 className="mb-4 text-sm font-semibold">{modo === "convite" ? "Quem você está convidando" : "Dados do usuário"}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {modo === "convite" ? (
            <Campo id="email" label="E-mail" obrigatorio erro={erro("email")} dica="A pessoa recebe um link para criar a senha">
              <Input id="email" name="email" type="email" aria-invalid={!!erro("email")} autoFocus />
            </Campo>
          ) : (
            <Campo id="email" label="E-mail">
              <Input id="email" value={valores.email ?? ""} disabled />
            </Campo>
          )}
          {modo === "convite" ? (
            <NomeComFicha fichas={fichas ?? []} erro={erro("nome") ?? erro("employee_id")} valorInicial={valores.nome ?? ""} />
          ) : (
            <Campo id="nome" label="Nome" obrigatorio erro={erro("nome")}>
              <Input id="nome" name="nome" defaultValue={valores.nome ?? ""} maxLength={80} aria-invalid={!!erro("nome")} />
            </Campo>
          )}
          <Campo id="papel" label="Papel" obrigatorio erro={erro("papel")} dica={DESCRICAO_PAPEL[papel]}>
            <SelectNativo id="papel" name="papel" value={papel} onChange={(e) => setPapel(e.target.value as AppRole)}>
              {GRUPOS_PAPEL.map((g) => (
                <optgroup key={g.titulo} label={g.titulo}>
                  {g.papeis.map((p) => (
                    <option key={p} value={p}>
                      {PAPEL_LABEL[p]}
                    </option>
                  ))}
                </optgroup>
              ))}
            </SelectNativo>
          </Campo>
          {papel !== "admin" && !ehCargoAdmin(papel) && (
            <label className="flex items-start gap-2.5 rounded-lg border bg-muted/30 p-3 text-sm sm:col-span-2">
              <input
                type="checkbox"
                name="admin_sistema"
                checked={travarAdminSistema || adminSistema}
                onChange={(e) => setAdminSistema(e.target.checked)}
                disabled={travarAdminSistema}
                className="mt-0.5 size-4"
              />
              {travarAdminSistema && <input type="hidden" name="admin_sistema" value="on" />}
              <span>
                <span className="font-medium">Administrador do sistema</span>
                <span className="block text-xs text-muted-foreground">
                  Todos os poderes do Administrador (usuários, permissões, integrações, salários, folha, auditoria), mantendo o cargo {PAPEL_LABEL[papel]}. Só para quem cuida do sistema.
                  {travarAdminSistema && " No seu próprio usuário fica sempre marcado, para você não perder o acesso."}
                </span>
              </span>
            </label>
          )}
          {ganhaPoderes && (
            <label className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 sm:col-span-2">
              <input
                type="checkbox"
                name="confirma_admin"
                aria-invalid={!!erro("confirma_admin")}
                aria-describedby={erro("confirma_admin") ? "confirma_admin-erro" : undefined}
                className="mt-0.5 size-4"
              />
              <span>
                <span className="font-medium">Confirmo que esta pessoa terá todos os poderes de administrador</span>
                <span className="block text-xs">Ela vai ver e alterar tudo: salários, folha, financeiro, usuários, permissões e integrações.</span>
                {erro("confirma_admin") && (
                  <span id="confirma_admin-erro" role="alert" className="mt-1 block text-xs font-medium text-destructive">
                    {erro("confirma_admin")}
                  </span>
                )}
              </span>
            </label>
          )}
          {papel !== "admin" && !ehCargoAdmin(papel) && papel !== "manutencao" && papel !== "relogio" && (
            <label className="flex items-start gap-2.5 rounded-lg border bg-muted/30 p-3 text-sm sm:col-span-2">
              <input type="checkbox" name="equipe_manutencao" defaultChecked={valores.equipeManutencao ?? false} className="mt-0.5 size-4" />
              <span>
                <span className="font-medium">Equipe de manutenção</span>
                <span className="block text-xs text-muted-foreground">
                  Subcargo: abre o painel de Manutenção e vê e atende os chamados de manutenção de todas as lojas, mantendo o cargo {PAPEL_LABEL[papel]}.
                </span>
              </span>
            </label>
          )}
          <Campo id="branch_id" label="Unidade principal" erro={erro("branch_id")} dica={porFilial ? "Define o que gerente/usuário enxergam" : "Opcional para papéis corporativos"}>
            <SelectNativo id="branch_id" name="branch_id" defaultValue={valores.branch_id ?? ""}>
              <option value="">—</option>
              {[...grupos.entries()].map(([grupo, lista]) => (
                <optgroup key={grupo} label={grupo}>
                  {lista.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.codigo} — {u.nome}
                      {u.ativo ? "" : " (inativa)"}
                    </option>
                  ))}
                </optgroup>
              ))}
            </SelectNativo>
          </Campo>
          {papel === "coordenador" && (
            <Campo id="regional" label="Regional que coordena" obrigatorio erro={erro("regional")} dica="Ele enxerga todas as lojas dessa regional, inclusive as que forem abertas depois.">
              <SelectNativo id="regional" name="regional" defaultValue={valores.regional ?? ""} aria-invalid={!!erro("regional")}>
                <option value="">— escolha —</option>
                {regionais.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </SelectNativo>
            </Campo>
          )}
          {modo === "edicao" && (
            <label className="flex items-center gap-2 pt-6 text-sm">
              <input type="checkbox" name="ativo" defaultChecked={valores.ativo ?? true} disabled={ehProprioUsuario} className="size-4 accent-fct-tinta" />
              Acesso ativo
              {ehProprioUsuario && <input type="hidden" name="ativo" value="on" />}
            </label>
          )}
        </div>
      </section>

      {telasEscolhidas && (
        <section className="rounded-xl border border-primary/40 bg-card p-5">
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">Telas que ele vê</h2>
            <span className="text-xs text-muted-foreground">
              {telas.size} {telas.size === 1 ? "tela marcada" : "telas marcadas"}
            </span>
          </div>
          <p className="mb-4 text-xs text-muted-foreground">
            Marque tudo o que o {PAPEL_LABEL[papel]} pode abrir. O menu dele mostra só essas telas, com os dados de todas as lojas, e ele não consegue alterar nada: só consulta. Telas só de
            administrador (usuários, permissões, integrações e robôs) não entram na lista.
          </p>
          {telas.size === 0 && <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">Nenhuma tela marcada: ele entra no sistema e não vê nada no menu.</p>}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {TELAS_ESCOLHIVEIS.map((g) => {
              const rotas = g.itens.map((i) => i.href);
              const todas = rotas.every((r) => telas.has(r));
              return (
                <fieldset key={g.titulo} className="rounded-lg border p-3">
                  <legend className="flex w-full items-center justify-between gap-2 px-1">
                    <span className="rotulo">{g.titulo}</span>
                  </legend>
                  <label className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
                    <input type="checkbox" checked={todas} onChange={(e) => marcarTelas(rotas, e.target.checked)} className="size-3.5 accent-fct-tinta" />
                    Marcar todas do grupo
                  </label>
                  <ul className="space-y-1">
                    {g.itens.map((i) => (
                      <li key={i.href}>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="telas" value={i.href} checked={telas.has(i.href)} onChange={(e) => marcarTelas([i.href], e.target.checked)} className="size-4 accent-fct-tinta" />
                          {i.label}
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              );
            })}
          </div>
        </section>
      )}

      {modo === "edicao" && funcionarios && (
        <section className="rounded-xl border bg-card p-5">
          <h2 className="mb-1 text-sm font-semibold">Cadastro de funcionário</h2>
          <p className="mb-3 text-xs text-muted-foreground">
            Ligue o usuário ao funcionário do cadastro do RH. É assim que o colaborador vê as quebras de caixa dele (quem justifica é o gestor da loja, escolhido pelo financeiro).
          </p>
          <SelectNativo id="employee_id" name="employee_id" defaultValue={valores.employee_id ?? ""} aria-label="Funcionário ligado ao usuário">
            <option value="">— não é funcionário / não ligar —</option>
            {funcionarios.map((f) => (
              <option key={f.id} value={f.id}>
                {f.rotulo}
              </option>
            ))}
          </SelectNativo>
        </section>
      )}

      {modo === "edicao" && (
        <section className="rounded-xl border bg-card p-5">
          <h2 className="mb-1 text-sm font-semibold">Canal de denúncias</h2>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="responde_denuncias" defaultChecked={valores.respondeDenuncias ?? false} className="mt-0.5 size-4 accent-fct-tinta" />
            <span>
              <strong>Faz parte do comitê:</strong> pode ler e responder as denúncias recebidas. O nome aparece para quem vai denunciar.
            </span>
          </label>
        </section>
      )}

      {modo === "edicao" && !ehProprioUsuario && (
        <section className="rounded-xl border bg-card p-5">
          <h2 className="mb-1 text-sm font-semibold">Módulos bloqueados</h2>
          <p className="mb-4 text-xs text-muted-foreground">Os módulos marcados somem do menu e as telas deles ficam sem acesso para esta pessoa, mesmo que o papel libere (vale também para administrador).</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {MODULOS_BLOQUEAVEIS.map((m) => (
              <label key={m} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="modulos_bloqueados" value={m} defaultChecked={valores.modulosBloqueados?.includes(m) ?? false} className="size-4 accent-fct-red" />
                {m}
              </label>
            ))}
          </div>
        </section>
      )}

      {papel !== "coordenador" && (
        <section className="rounded-xl border bg-card p-5">
          <h2 className="mb-1 text-sm font-semibold">{cuidaDaLoja(papel) ? "Outras filiais que ele cuida" : "Unidades adicionais"}</h2>
          <p className="mb-4 text-xs text-muted-foreground">
            {cuidaDaLoja(papel)
              ? `${papel === "gerente" ? "Gerente" : "Líder"} de mais de uma loja: marque as outras filiais além da principal. Ele vê funcionários, chamados e quebras de caixa delas e justifica as quebras quando a loja não tiver outro gestor.`
              : porFilial
                ? "O usuário enxerga a unidade principal e as marcadas aqui."
                : "Papéis corporativos já enxergam todas as unidades; esta lista não tem efeito para eles."}
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[...grupos.entries()].map(([grupo, lista]) => (
              <div key={grupo}>
                <p className="mb-1.5 rotulo">{grupo}</p>
                <ul className="space-y-1">
                  {lista.map((u) => (
                    <li key={u.id}>
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name="filiais" value={u.id} defaultChecked={selecionadas.has(u.id)} className="size-4 accent-fct-tinta" />
                        <span className="font-mono text-xs text-fct-tinta">{u.codigo}</span> {u.nome}
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="flex items-center gap-2">
        <BotaoSalvar rotuloPendente={modo === "convite" ? "Enviando…" : "Salvando…"}>{modo === "convite" ? "Enviar convite" : "Salvar"}</BotaoSalvar>
        <Button type="button" variant="ghost" nativeButton={false} render={<Link href="/configuracoes/usuarios" />}>
          Cancelar
        </Button>
      </div>
    </Formulario>
  );
}
