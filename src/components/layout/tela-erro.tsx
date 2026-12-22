"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ArrowLeft, RotateCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Código do erro do servidor: o mesmo número aparece no log, então quem atende acha a causa por ele. */
export function codigoDoErro(erro: unknown) {
  if (!erro || typeof erro !== "object" || !("digest" in erro)) return null;
  return typeof erro.digest === "string" && /^[\w@-]{1,60}$/.test(erro.digest) ? erro.digest : null;
}

/** Tela que não carregou: diz o que houve, deixa tentar de novo e mostra o código para informar à TI. */
export function TelaErro({
  erro,
  tentarDeNovo,
  titulo = "Não consegui carregar esta tela",
  descricao = "Pode ser uma falha momentânea na conexão com o banco. Seus dados não foram alterados.",
}: {
  erro: unknown;
  tentarDeNovo: () => void;
  titulo?: string;
  descricao?: string;
}) {
  useEffect(() => {
    console.error("[tela]", erro);
  }, [erro]);
  const codigo = codigoDoErro(erro);
  return (
    <div role="alert" className="mx-auto flex max-w-lg flex-col items-center py-12 text-center sm:py-20">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <TriangleAlert className="size-5" aria-hidden />
      </span>
      <h1 className="mt-5 text-xl text-balance">{titulo}</h1>
      <p className="mt-2 text-sm text-balance text-muted-foreground">{descricao}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Button type="button" onClick={() => tentarDeNovo()}>
          <RotateCw data-icon="inline-start" aria-hidden />
          Tentar de novo
        </Button>
        <Button variant="ghost" nativeButton={false} render={<Link href="/portal" />}>
          <ArrowLeft data-icon="inline-start" aria-hidden />
          Voltar ao início
        </Button>
      </div>
      {codigo && (
        <p className="mt-6 text-xs text-muted-foreground">
          Se continuar, abra um chamado para a TI com este código: <span className="font-mono text-foreground select-all">{codigo}</span>
        </p>
      )}
    </div>
  );
}
