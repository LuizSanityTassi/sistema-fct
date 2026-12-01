"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { duracao } from "@/lib/estoque/motor";
import { cn } from "@/lib/utils";
import { AbaAuditoria } from "./aba-auditoria";
import { AbaEscanear } from "./aba-escanear";
import { AbaHistorico } from "./aba-historico";
import { AbaResultado } from "./aba-resultado";
import { ContagemLoja } from "./loja";
import { DialogoNaoCadastrado, DialogoProduto } from "./produto";
import { Confirmar } from "./ui";

type Aba = "auditoria" | "escanear" | "resultado" | "historico";
const ABAS: { k: Aba; rotulo: string }[] = [
  { k: "escanear", rotulo: "Contar" },
  { k: "resultado", rotulo: "Resultado" },
  { k: "historico", rotulo: "Histórico" },
  { k: "auditoria", rotulo: "Equipe e dados" },
];

export function AppContagem({ id, nomePadrao, link, qrSvg, nova }: { id: string; nomePadrao: string; link: string; qrSvg: string; nova: boolean }) {
  const [loja] = useState(() => new ContagemLoja(id));
  useSyncExternalStore(loja.subscribe, loja.getVersao, () => 0);
  const [aba, setAba] = useState<Aba>(nova ? "auditoria" : "escanear");
  const [agora, setAgora] = useState(() => Date.now());
  const [toast, setToast] = useState<string | null>(null);
  const [produto, setProduto] = useState<number | null>(null);
  const [naoCad, setNaoCad] = useState<string | null>(null);
  const [revelar, setRevelar] = useState<"pedir" | "ok" | null>(null);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    loja.definirAviso((msg) => {
      setToast(msg);
      if (t) clearTimeout(t);
      t = setTimeout(() => setToast(null), 6000);
    });
    void loja.iniciar(nomePadrao);
    const relogio = setInterval(() => setAgora(Date.now()), 1000);
    return () => {
      clearInterval(relogio);
      if (t) clearTimeout(t);
      loja.definirAviso(null);
      loja.parar();
    };
  }, [loja, nomePadrao]);

  if (loja.carregando)
    return (
      <div className="flex items-center gap-2 rounded-xl border bg-card p-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Baixando a base de produtos…
      </div>
    );
  if (loja.erro && !loja.meta)
    return (
      <div className="rounded-xl border bg-card p-6 text-sm">
        <p className="font-medium text-destructive">{loja.erro}</p>
        <Link href="/auditoria/estoque/contagem" className="mt-3 inline-flex items-center gap-1 text-sm underline">
          <ArrowLeft className="size-4" aria-hidden /> Entrar com outro código
        </Link>
      </div>
    );
  const meta = loja.meta!;
  const S = loja.S;
  // na cega, a equipe só vê o resultado depois de finalizada; quem audita vê, com um aviso antes
  const podeVerResultado = loja.gestor || loja.veEstoque || S.finalizada || !meta.temEstoque;
  const mostrarEstoqueNaContagem = loja.veEstoque && (meta.modo === "assistida" || S.finalizada);
  const relogio = S.inicio ? (S.finalizada ? "Encerrada · " : "") + duracao((S.fim || agora) - S.inicio).relogio : "Ainda não começou";
  const n = loja.naoEnviados;

  function irPara(k: Aba) {
    if (k === "resultado" && meta.modo === "cega" && loja.gestor && !S.finalizada && revelar !== "ok") {
      setRevelar("pedir");
      return;
    }
    setAba(k);
    window.scrollTo(0, 0);
  }

  return (
    <div className="grid gap-4">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-muted-foreground">Auditoria de estoque · código {meta.codigo}</p>
          <h1 className="text-lg font-semibold">{meta.filial}</h1>
          <p className="text-xs text-muted-foreground">
            {loja.L?.user}
            {loja.gestor ? " (audita a loja)" : ""} · {meta.modo === "cega" ? "auditoria cega" : "auditoria assistida"}
          </p>
        </div>
        <span className="rounded-full border px-3 py-1 font-mono text-sm tabular-nums">{relogio}</span>
        {loja.online === false ? (
          <Status tom="perigo">Sem conexão{n ? ` · ${n} esperando envio` : ""}</Status>
        ) : n ? (
          <Status tom="atencao">Enviando {n}…</Status>
        ) : loja.online ? (
          <Status tom="sucesso">Sincronizado</Status>
        ) : (
          <Status tom="neutro">Conectando…</Status>
        )}
      </header>

      <nav aria-label="Abas da auditoria" className="flex flex-wrap gap-2">
        {ABAS.filter((a) => a.k !== "resultado" || podeVerResultado).map((a) => (
          <button
            key={a.k}
            type="button"
            onClick={() => irPara(a.k)}
            aria-current={aba === a.k ? "page" : undefined}
            className={cn("rounded-full border px-4 py-1.5 text-sm font-medium", aba === a.k ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40")}
          >
            {a.rotulo}
          </button>
        ))}
      </nav>

      {aba === "escanear" && <AbaEscanear loja={loja} mostrarEstoque={mostrarEstoqueNaContagem} relogio={relogio} agora={agora} abrirProduto={setProduto} abrirNaoCadastrado={setNaoCad} />}
      {aba === "resultado" && podeVerResultado && <AbaResultado loja={loja} agora={agora} abrirProduto={setProduto} abrirNaoCadastrado={setNaoCad} />}
      {aba === "historico" && <AbaHistorico loja={loja} />}
      {aba === "auditoria" && <AbaAuditoria loja={loja} link={link} qrSvg={qrSvg} agora={agora} irParaContagem={() => irPara("escanear")} />}

      {produto != null && <DialogoProduto key={produto} loja={loja} indice={produto} mostrarEstoque={aba === "resultado" ? loja.veEstoque : mostrarEstoqueNaContagem} aoFechar={() => setProduto(null)} />}
      {naoCad != null && <DialogoNaoCadastrado key={naoCad} loja={loja} codigo={naoCad} aoFechar={() => setNaoCad(null)} />}
      <Confirmar
        aberto={revelar === "pedir"}
        titulo="Auditoria cega"
        rotulo="Ver o resultado"
        aoFechar={() => setRevelar(null)}
        aoConfirmar={() => {
          setRevelar("ok");
          setAba("resultado");
        }}
      >
        A tela de resultado mostra o estoque da Trier. Não mostre para quem ainda está contando.
      </Confirmar>

      {toast && (
        <div role="status" className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl bg-neutral-900 px-4 py-3 text-sm text-white shadow-lg">
          {toast}
          <Button type="button" variant="link" size="sm" className="ml-2 h-auto p-0 text-white" onClick={() => setToast(null)}>
            Fechar
          </Button>
        </div>
      )}
    </div>
  );
}
