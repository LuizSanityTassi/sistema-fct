import { Aviso } from "@/components/layout/aviso";
import type { FalhaOmie } from "@/lib/data/fluxo-caixa";
import { formatarDataHora } from "@/lib/formatos";

/** As últimas leituras do Omie que deram problema: o a pagar da tela pode estar velho. */
export function AvisoOmie({ falhas }: { falhas: FalhaOmie[] }) {
  return falhas.map((f) => (
    <Aviso key={f.id} tom="atencao" className="mb-4" titulo="O a pagar do Omie pode estar desatualizado">
      Leitura de {formatarDataHora(f.quando)}: {f.texto}
    </Aviso>
  ));
}
