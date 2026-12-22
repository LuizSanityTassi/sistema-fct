"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Refaz as consultas da tela sem sair dela (os filtros e o que está digitado ficam como estão). */
export function TentarDeNovo({ className, children = "Tentar de novo" }: { className?: string; children?: React.ReactNode }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  return (
    <Button type="button" variant="outline" size="sm" className={className} disabled={pendente} onClick={() => iniciar(() => router.refresh())}>
      <RotateCw data-icon="inline-start" className={pendente ? "animate-spin motion-reduce:animate-none" : undefined} aria-hidden />
      {pendente ? "Consultando…" : children}
    </Button>
  );
}
