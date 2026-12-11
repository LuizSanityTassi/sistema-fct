"use client";

import { useState } from "react";
import { SelectNativo } from "@/components/form/campo";
import { Input } from "@/components/ui/input";

const TIPOS = { nome: "Produto (pelo nome)", subcategoria: "Subcategoria", categoria: "Categoria", laboratorio: "Laboratório / marca" } as const;
type Tipo = keyof typeof TIPOS;

/** O que analisar: produtos pelo nome (ex. "pampers"), uma subcategoria, uma categoria ou um laboratório. */
export function CampoAlvo({ tipo: tipoInicial, alvo, categorias, subcategorias, laboratorios }: { tipo: Tipo; alvo: string; categorias: string[]; subcategorias: string[]; laboratorios: string[] }) {
  const [tipo, setTipo] = useState<Tipo>(tipoInicial);
  const lista = tipo === "categoria" ? categorias : tipo === "subcategoria" ? subcategorias : laboratorios;
  return (
    <>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Analisar</span>
        <SelectNativo name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)} className="w-48">
          {(Object.keys(TIPOS) as Tipo[]).map((t) => (
            <option key={t} value={t}>
              {TIPOS[t]}
            </option>
          ))}
        </SelectNativo>
      </label>
      {tipo === "nome" ? (
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Nome contém</span>
          <Input key="nome" name="alvo" defaultValue={tipoInicial === "nome" ? alvo : ""} placeholder="ex.: pampers, protetor solar" minLength={3} required className="w-64" />
        </label>
      ) : (
        <label className="grid gap-1 text-sm">
          <span className="font-medium">{TIPOS[tipo]}</span>
          <SelectNativo key={tipo} name="alvo" defaultValue={tipo === tipoInicial ? alvo : ""} required className="w-64">
            <option value="">Escolha…</option>
            {lista.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </SelectNativo>
        </label>
      )}
    </>
  );
}
