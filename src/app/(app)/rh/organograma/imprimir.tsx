"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ImprimirOrganograma() {
  return (
    <Button size="sm" variant="outline" onClick={() => window.print()}>
      <Printer data-icon="inline-start" /> Imprimir ou PDF
    </Button>
  );
}
