"use client";

import { useRouter } from "next/navigation";
import { SelectNativo } from "@/components/form/campo";

export type OpcaoFilialVendas = { id: string; rotulo: string; grupo: string };

/** Escolha de uma filial só no painel de vendas (a lista é a das lojas que a pessoa vê). `extra` = filtros mantidos. */
export function EscolhaFilial({ lojas, atual, extra = "" }: { lojas: OpcaoFilialVendas[]; atual: string; extra?: string }) {
  const router = useRouter();
  const grupos = [...new Set(lojas.map((l) => l.grupo))];
  return (
    <label className="flex items-center">
      <span className="sr-only">Ver uma filial só</span>
      <SelectNativo
        value={atual}
        onChange={(e) => {
          const q = [extra, e.target.value ? `filial=${encodeURIComponent(e.target.value)}` : ""].filter(Boolean).join("&");
          router.push(q ? `/vendas?${q}` : "/vendas");
        }}
        className="w-56 bg-card"
      >
        <option value="">{atual ? "Todas as filiais" : "Uma filial…"}</option>
        {grupos.map((g) => (
          <optgroup key={g} label={g}>
            {lojas
              .filter((l) => l.grupo === g)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.rotulo}
                </option>
              ))}
          </optgroup>
        ))}
      </SelectNativo>
    </label>
  );
}
