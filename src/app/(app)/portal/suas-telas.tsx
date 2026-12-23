"use client";

import Link from "next/link";
import { History, Star } from "lucide-react";
import { useAtalhos } from "@/components/layout/usar-atalhos";
import { telasDaLista } from "@/lib/minhas-telas";
import type { NavItem } from "@/lib/nav";
import type { AppRole } from "@/lib/roles";

type Props = { usuario: string; papel: AppRole; telasExtras: string[]; bloqueios: string[] };

function Lista({ titulo, icone: Icone, telas }: { titulo: string; icone: typeof Star; telas: NavItem[] }) {
  return (
    <div>
      <h3 className="flex items-center gap-1.5 px-5 pb-1 text-xs font-medium text-muted-foreground">
        <Icone className="size-3.5" aria-hidden />
        {titulo}
      </h3>
      <ul className="px-2">
        {telas.map((t) => (
          <li key={t.href}>
            <Link href={t.href} className="block truncate rounded-md px-3 py-1.5 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Favoritos e últimos acessos guardados neste navegador. */
export function SuasTelas({ usuario, ...quem }: Props) {
  const marcados = useAtalhos("favoritos", usuario);
  const visitados = useAtalhos("recentes", usuario);
  const favoritos = telasDaLista(marcados, quem);
  const recentes = telasDaLista(visitados.filter((h) => !marcados.includes(h)), quem).slice(0, 5);
  return (
    <div className="space-y-3 pb-3">
      {favoritos.length > 0 ? (
        <Lista titulo="Favoritos" icone={Star} telas={favoritos} />
      ) : (
        <p className="px-5 text-sm text-muted-foreground">Em qualquer tela, clique na estrela ao lado do nome para ela aparecer aqui e no menu.</p>
      )}
      {recentes.length > 0 && <Lista titulo="Últimos acessos" icone={History} telas={recentes} />}
    </div>
  );
}
