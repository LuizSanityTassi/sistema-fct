import { CloudOff } from "lucide-react";
import { Aviso } from "@/components/layout/aviso";
import { EstadoVazio } from "@/components/layout/painel";
import { TentarDeNovo } from "@/components/layout/tentar-de-novo";
import { textoAreasComFalha, type CentralPendencias } from "@/lib/pendencias/central";

/** Parte das verificações falhou: diz quais módulos não deu para conferir, para ninguém ler o silêncio como "em dia". */
export function AvisoVerificacaoIncompleta({ central, className }: { central: CentralPendencias; className?: string }) {
  if (central.estado !== "parcial") return null;
  return (
    <Aviso tom="atencao" className={className} titulo={`Não consegui verificar ${textoAreasComFalha(central.falhas)}`} acao={<TentarDeNovo />}>
      <p>O que aparece aqui pode estar incompleto. Faltou conferir:</p>
      <ul className="mt-1 list-disc pl-4">
        {central.falhas.map((f) => (
          <li key={`${f.area}-${f.verificacao}`}>
            {f.area}: {f.verificacao}
          </li>
        ))}
      </ul>
    </Aviso>
  );
}

/** Nenhuma verificação deu certo: não há número nenhum para mostrar. */
export function PendenciasIndisponiveis({ compacto, className }: { compacto?: boolean; className?: string }) {
  return (
    <div role="alert" className={className}>
      <EstadoVazio
        compacto={compacto}
        icone={CloudOff}
        titulo="Não consegui consultar as pendências"
        descricao="Isso não quer dizer que esteja tudo em dia. Pode ser uma falha momentânea na conexão com o banco."
        acao={<TentarDeNovo />}
      />
    </div>
  );
}
