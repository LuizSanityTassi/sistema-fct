"use client";

import * as React from "react";
import { useActionState } from "react";
import { CheckCircle2, Eye, EyeOff, Search } from "lucide-react";
import { Campo, ErroFormulario } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { EstadoDiagnostico, EstadoIntegracao } from "./actions";

type Acao = (prev: EstadoIntegracao, fd: FormData) => Promise<EstadoIntegracao>;

function Sucesso({ msg }: { msg?: string }) {
  if (!msg) return null;
  return (
    <p className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
      <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> {msg}
    </p>
  );
}

/** Campo de senha/chave com botão de mostrar; vazio = mantém o que já está salvo. */
function Segredo({ id, name, label, salvo, final }: { id: string; name: string; label: string; salvo: boolean; final?: string }) {
  const [ver, setVer] = React.useState(false);
  return (
    <Campo id={id} label={label} dica={salvo ? `já salvo${final ? ` (termina em ${final})` : ""} — deixe em branco para manter` : "ainda não cadastrado"}>
      <div className="flex gap-1">
        <Input id={id} name={name} type={ver ? "text" : "password"} autoComplete="new-password" placeholder={salvo ? "••••••••" : ""} className="font-mono" />
        <Button type="button" variant="ghost" size="icon" onClick={() => setVer((v) => !v)} aria-label={ver ? "Esconder" : "Mostrar"}>
          {ver ? <EyeOff /> : <Eye />}
        </Button>
      </div>
    </Campo>
  );
}

function Botoes({ pendente, podeLimpar, rotulo }: { pendente: boolean; podeLimpar: boolean; rotulo: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" name="testar" value="1" disabled={pendente}>
        {pendente ? "Salvando e testando…" : `Salvar e testar ${rotulo}`}
      </Button>
      <Button type="submit" variant="outline" disabled={pendente}>
        Só salvar
      </Button>
      {podeLimpar && (
        <Button type="submit" name="limpar" value="1" variant="ghost" disabled={pendente} className="text-red-700">
          Apagar credenciais
        </Button>
      )}
    </div>
  );
}

export function TrierForm({ action, status }: { action: Acao; status: { url: string; usuario: boolean; senha: boolean; origemAmbiente: boolean } }) {
  const [estado, formAction, pendente] = useActionState(action, {});
  return (
    <Formulario estado={estado} action={formAction} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-3">
        <Campo id="trier-url" label="Endereço do Trier" dica="padrão: o servidor da rede (redefct.ddns.com.br:4647)">
          <Input id="trier-url" name="url" placeholder={status.url} className="font-mono text-xs" />
        </Campo>
        <Campo id="trier-usuario" label="Código do usuário" dica={status.usuario ? "já salvo — deixe em branco para manter" : "usuário do Trier criado só para o robô"}>
          <Input id="trier-usuario" name="usuario" autoComplete="off" />
        </Campo>
        <Segredo id="trier-senha" name="senha" label="Senha" salvo={status.senha} />
      </div>
      {status.origemAmbiente && <p className="text-xs text-muted-foreground">Hoje o robô usa as variáveis de ambiente do servidor. O que você salvar aqui passa a valer no lugar delas.</p>}
      <ErroFormulario mensagem={estado.erro} />
      <Sucesso msg={estado.ok} />
      <Botoes pendente={pendente} podeLimpar={status.usuario || status.senha} rotulo="login no Trier" />
    </Formulario>
  );
}

export function OmieForm({ action, empresa, nome, status }: { action: Acao; empresa: "nazario" | "varela"; nome: string; status: { appKey: boolean; appSecret: boolean; final: string; origemAmbiente: boolean } }) {
  const [estado, formAction, pendente] = useActionState(action, {});
  return (
    <Formulario estado={estado} action={formAction} className="space-y-3">
      <input type="hidden" name="empresa" value={empresa} />
      <div className="grid gap-3 md:grid-cols-2">
        <Segredo id={`omie-${empresa}-key`} name="app_key" label={`app_key — Omie ${nome}`} salvo={status.appKey} final={status.final} />
        <Segredo id={`omie-${empresa}-secret`} name="app_secret" label={`app_secret — Omie ${nome}`} salvo={status.appSecret} />
      </div>
      {status.origemAmbiente && <p className="text-xs text-muted-foreground">Hoje esta empresa usa as variáveis de ambiente do servidor. O que você salvar aqui passa a valer no lugar delas.</p>}
      <ErroFormulario mensagem={estado.erro} />
      <Sucesso msg={estado.ok} />
      <Botoes pendente={pendente} podeLimpar={status.appKey || status.appSecret} rotulo={`a Omie ${nome}`} />
    </Formulario>
  );
}

export function SmtpForm({ action, status }: { action: Acao; status: { host: boolean; porta: boolean; usuario: boolean; senha: boolean; padrao: { host: string; porta: number; usuario: string } } }) {
  const [estado, formAction, pendente] = useActionState(action, {});
  const dica = (salvo: boolean, padrao: string) => (salvo ? "já salvo — deixe em branco para manter" : `padrão: ${padrao}`);
  return (
    <Formulario estado={estado} action={formAction} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-[2fr_1fr_2fr_2fr]">
        <Campo id="smtp-host" label="Servidor" dica={dica(status.host, status.padrao.host)}>
          <Input id="smtp-host" name="host" placeholder={status.padrao.host} autoComplete="off" className="font-mono text-xs" />
        </Campo>
        <Campo id="smtp-porta" label="Porta" dica={dica(status.porta, String(status.padrao.porta))}>
          <Input id="smtp-porta" name="porta" inputMode="numeric" placeholder={String(status.padrao.porta)} autoComplete="off" />
        </Campo>
        <Campo id="smtp-usuario" label="Usuário (e-mail)" dica={dica(status.usuario, status.padrao.usuario)}>
          <Input id="smtp-usuario" name="usuario" type="email" placeholder={status.padrao.usuario} autoComplete="off" />
        </Campo>
        <Segredo id="smtp-senha" name="senha" label="Senha da caixa de e-mail" salvo={status.senha} />
      </div>
      <ErroFormulario mensagem={estado.erro} />
      <Sucesso msg={estado.ok} />
      <Botoes pendente={pendente} podeLimpar={status.host || status.porta || status.usuario || status.senha} rotulo="o e-mail" />
    </Formulario>
  );
}

export function BunkerForm({ action, salvo }: { action: Acao; salvo: boolean }) {
  const [estado, formAction, pendente] = useActionState(action, {});
  return (
    <Formulario estado={estado} action={formAction} className="space-y-3">
      <div className="max-w-xl">
        <Segredo id="bunker-chave" name="chave" label="authorizationCode (API do Bunker)" salvo={salvo} />
      </div>
      <ErroFormulario mensagem={estado.erro} />
      <Sucesso msg={estado.ok} />
      <Botoes pendente={pendente} podeLimpar={salvo} rotulo="o Bunker" />
    </Formulario>
  );
}

export function GoogleMapsForm({ action, salvo, final }: { action: Acao; salvo: boolean; final: string }) {
  const [estado, formAction, pendente] = useActionState(action, {});
  return (
    <Formulario estado={estado} action={formAction} className="space-y-3">
      <div className="max-w-xl">
        <Segredo id="google-chave" name="chave" label="Chave da API do Google Maps (Places API New)" salvo={salvo} final={final} />
      </div>
      <ErroFormulario mensagem={estado.erro} />
      <Sucesso msg={estado.ok} />
      <Botoes pendente={pendente} podeLimpar={salvo} rotulo="o Google" />
    </Formulario>
  );
}

type AcaoDiagnostico =(prev: EstadoDiagnostico, fd: FormData) => Promise<EstadoDiagnostico>;

const TEXTOS_DIAGNOSTICO = {
  caixa: {
    titulo: "Relatórios de caixa (diferença de caixa)",
    descricao: "Teste da leitura: o robô gera no Trier o “Relatório de Diferenças de Caixa” do dia (todos os caixas da filial informada, em Excel) e baixa os scripts das telas de caixa. Na versão final ele percorre todas as filiais sozinho. Só lê: não muda nada no Trier. Pode levar até 4 minutos.",
    dia: "Dia dos caixas",
    botao: "Procurar relatórios de caixa",
  },
  vendas: {
    titulo: "Relatórios de vendas (painel, metas, vendedores, tele-entrega)",
    descricao: "O robô procura no menu do Trier todos os relatórios de vendas, anota os filtros de cada um e gera uma amostra do dia da filial informada, em Excel. Com isso eu escolho de onde tirar faturamento, nº de vendas, vendedores e tele-entrega. Só lê: não muda nada no Trier. Pode levar até 5 minutos.",
    dia: "Dia das vendas",
    botao: "Procurar relatórios de vendas",
  },
} as const;

/** Procura no menu do Trier os relatórios de caixa ou de vendas (para montar a busca automática de cada um). */
export function DiagnosticoTrierForm({ action, ontem, ultimo, tema = "caixa" }: { action: AcaoDiagnostico; ontem: string; ultimo: string | null; tema?: keyof typeof TEXTOS_DIAGNOSTICO }) {
  const [estado, formAction, pendente] = useActionState(action, {});
  const t = TEXTOS_DIAGNOSTICO[tema];
  return (
    <Formulario estado={estado} aoSalvar="manter" action={formAction} className="space-y-3 border-t pt-4">
      <div>
        <h3 className="text-sm font-semibold">{t.titulo}</h3>
        <p className="text-xs text-muted-foreground">
          {t.descricao}
          {ultimo && ` Último diagnóstico: ${ultimo}.`}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Campo id={`diag-${tema}-dia`} label={t.dia}>
          <Input id={`diag-${tema}-dia`} name="dia" type="date" defaultValue={ontem} className="w-44" />
        </Campo>
        <Campo id={`diag-${tema}-filial`} label="Filial do teste (nº no Trier)">
          <Input id={`diag-${tema}-filial`} name="filial" inputMode="numeric" defaultValue="2" className="w-28" />
        </Campo>
        <Button type="submit" variant="outline" disabled={pendente}>
          <Search data-icon="inline-start" />
          {pendente ? "Procurando no Trier…" : t.botao}
        </Button>
      </div>
      <ErroFormulario mensagem={estado.erro} />
      <Sucesso msg={estado.ok} />
      {estado.relatorios && estado.relatorios.length > 0 && (
        <ul className="space-y-1.5 text-sm">
          {estado.relatorios.map((r) => (
            <li key={r.pagina} className="rounded-lg border bg-muted/30 px-3 py-2">
              <span className="font-mono text-xs font-semibold">{r.pagina}</span> <span className="text-muted-foreground">· {r.rotulo}</span>
              <span className="block text-xs text-muted-foreground">
                {r.acessivel ? `${r.campos} campo(s)` : "o usuário do robô não tem acesso a esta tela"}
                {r.gerado && ` · ${r.gerado}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Formulario>
  );
}

export function ClickForm({ action, status }: { action: Acao; status: { email: boolean; senha: boolean } }) {
  const [estado, formAction, pendente] = useActionState(action, {});
  return (
    <Formulario estado={estado} action={formAction} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        <Campo id="click-email" label="E-mail do usuário no Click" dica={status.email ? "já salvo — deixe em branco para manter" : "o mesmo login do clicksolutionsbi.com.br"}>
          <Input id="click-email" name="email" type="email" autoComplete="off" />
        </Campo>
        <Segredo id="click-senha" name="senha" label="Senha do Click" salvo={status.senha} />
      </div>
      <ErroFormulario mensagem={estado.erro} />
      <Sucesso msg={estado.ok} />
      <Botoes pendente={pendente} podeLimpar={status.email || status.senha} rotulo="o Click" />
    </Formulario>
  );
}
