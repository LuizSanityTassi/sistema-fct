"use client";

import * as React from "react";
import { chaveAtalhos, EVENTO_ATALHOS, lerLista, type TipoAtalho } from "@/lib/minhas-telas";

const VAZIA = "[]";
const ler = (chave: string) => {
  try {
    return window.localStorage.getItem(chave) ?? VAZIA;
  } catch {
    return VAZIA; // navegador sem armazenamento: segue sem atalhos
  }
};

const assinar = (avisar: () => void) => {
  window.addEventListener("storage", avisar);
  window.addEventListener(EVENTO_ATALHOS, avisar);
  return () => {
    window.removeEventListener("storage", avisar);
    window.removeEventListener(EVENTO_ATALHOS, avisar);
  };
};

export function gravarAtalhos(tipo: TipoAtalho, usuario: string, mudar: (lista: string[]) => string[]) {
  const chave = chaveAtalhos(tipo, usuario);
  const antes = ler(chave);
  const depois = JSON.stringify(mudar(lerLista(antes)));
  if (depois === antes) return;
  try {
    window.localStorage.setItem(chave, depois);
  } catch {
    return;
  }
  window.dispatchEvent(new Event(EVENTO_ATALHOS));
}

/** Endereços guardados neste navegador para a pessoa. Muda sozinho quando outra parte da tela (ou outra aba) grava. */
export function useAtalhos(tipo: TipoAtalho, usuario: string) {
  const chave = chaveAtalhos(tipo, usuario);
  const texto = React.useSyncExternalStore(assinar, () => ler(chave), () => VAZIA);
  return React.useMemo(() => lerLista(texto), [texto]);
}
