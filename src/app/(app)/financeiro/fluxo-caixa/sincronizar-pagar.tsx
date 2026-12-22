"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { sincronizarPagarAgora } from "./actions";

/** Puxa agora o a pagar dos próximos 45 dias direto do Omie (o robô faz o mesmo às 6h15 e às 12h15). */
export function SincronizarPagar({ podeEditar, ultima }: { podeEditar: boolean; ultima: string | null }) {
  const router = useRouter();
  const [estado, setEstado] = React.useState<{ tipo: "lendo" | "ok" | "erro"; texto?: string } | null>(null);

  const rodar = async () => {
    setEstado({ tipo: "lendo" });
    try {
      const r = await sincronizarPagarAgora();
      setEstado(r.erro ? { tipo: "erro", texto: r.erro } : { tipo: "ok", texto: r.mensagem });
    } catch {
      setEstado({ tipo: "erro", texto: "A leitura não respondeu. Ela pode ter terminado mesmo assim: atualize a página em alguns minutos e confira a hora da última sincronização." });
    }
    router.refresh(); // mesmo com erro, uma parte pode ter sido gravada
  };

  return (
    <section className="space-y-2 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">A pagar direto do Omie</h2>
      <p className="text-sm text-muted-foreground">
        O sistema lê no Omie, sozinho, as contas a pagar em aberto (por data de previsão) da VARELA e da NAZÁRIO: os próximos 45 dias às 6h15 e às 12h15, e o resto até 24 meses de madrugada.
        {ultima ? ` Última sincronização: ${ultima}.` : " Ainda não sincronizou."} Conta que venceu e continua em aberto não passa para o dia de hoje. A importação do relatório abaixo continua valendo como alternativa.
      </p>
      {podeEditar && (
        <Button type="button" variant="outline" size="sm" onClick={rodar} disabled={estado?.tipo === "lendo"}>
          {estado?.tipo === "lendo" ? "Lendo o Omie… (pode levar um minuto)" : "Sincronizar agora (próximos 45 dias)"}
        </Button>
      )}
      {estado?.texto && (
        <p role="status" className={`text-sm ${estado.tipo === "erro" ? "text-red-700" : "text-emerald-700"}`}>
          {estado.texto}
        </p>
      )}
    </section>
  );
}
