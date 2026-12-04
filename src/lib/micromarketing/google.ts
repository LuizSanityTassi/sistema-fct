// Google Places API (New), só no servidor: acha o endereço da loja e procura empresas no raio dela. A chave fica em
// Integrações (Vault) e nunca vai para o navegador. Cada busca de texto devolve até 20 lugares por página; o Google
// cobra por consulta (conta do Google da FCT).
import { distanciaM } from "./regras";

const BASE = "https://places.googleapis.com/v1/places:searchText";
const CAMPOS_LUGAR = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.types",
  "places.primaryType",
  "places.primaryTypeDisplayName",
  "places.nationalPhoneNumber",
  "places.websiteUri",
  "places.businessStatus",
].join(",");

/** O que se procura em volta da loja (o gerente escolhe). */
export const BUSCAS_EMPRESAS = [
  "empresa",
  "indústria",
  "escritório",
  "supermercado",
  "escola",
  "hospital clínica",
  "construtora",
  "transportadora",
  "condomínio",
  "comércio atacadista",
  "academia",
  "restaurante",
] as const;
export const PAGINAS_POR_BUSCA = 2;
/** Lugares que não são cliente de convênio (concorrentes e afins). */
const TIPOS_FORA = new Set(["pharmacy", "drugstore"]);

export type LugarGoogle = { id: string; nome: string; endereco: string; lat: number; lng: number; segmento: string; telefone: string; site: string; distanciaM: number };

type RespostaGoogle = {
  places?: {
    id: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    location?: { latitude: number; longitude: number };
    types?: string[];
    primaryType?: string;
    primaryTypeDisplayName?: { text?: string };
    nationalPhoneNumber?: string;
    websiteUri?: string;
    businessStatus?: string;
  }[];
  nextPageToken?: string;
  error?: { message?: string; status?: string };
};

async function buscarTexto(chave: string, corpo: Record<string, unknown>, campos: string): Promise<RespostaGoogle> {
  const r = await fetch(BASE, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": chave, "X-Goog-FieldMask": campos },
    body: JSON.stringify({ languageCode: "pt-BR", regionCode: "BR", ...corpo }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const j = (await r.json().catch(() => ({}))) as RespostaGoogle;
  if (!r.ok) {
    const msg = j.error?.message ?? `o Google respondeu ${r.status}`;
    if (j.error?.status === "PERMISSION_DENIED") throw new Error(`a chave não tem a Places API (New) ligada ou é restrita: ${msg}`);
    throw new Error(msg);
  }
  return j;
}

/** Acha um endereço (o da loja): a posição e o endereço como o Google escreve. */
export async function acharEndereco(chave: string, texto: string) {
  const j = await buscarTexto(chave, { textQuery: texto, pageSize: 1 }, "places.location,places.formattedAddress");
  const p = j.places?.[0];
  return p?.location ? { lat: p.location.latitude, lng: p.location.longitude, endereco: p.formattedAddress ?? texto } : null;
}

/** Retângulo em volta do centro (a busca de texto só aceita retângulo como limite). */
function retangulo(c: { lat: number; lng: number }, raioM: number) {
  const dLat = raioM / 111_320;
  const dLng = raioM / (111_320 * Math.cos((c.lat * Math.PI) / 180));
  return { low: { latitude: c.lat - dLat, longitude: c.lng - dLng }, high: { latitude: c.lat + dLat, longitude: c.lng + dLng } };
}

/** As empresas no raio da loja, uma vez cada (pelo id do Google), da mais perto para a mais longe. */
export async function buscarEmpresasPerto(chave: string, centro: { lat: number; lng: number }, raioM: number, termos: readonly string[]) {
  const achados = new Map<string, LugarGoogle>();
  let consultas = 0;
  const erros: string[] = [];
  for (const termo of termos) {
    let token: string | undefined;
    for (let pagina = 0; pagina < PAGINAS_POR_BUSCA; pagina++) {
      let j: RespostaGoogle;
      try {
        consultas++;
        j = await buscarTexto(chave, { textQuery: termo, pageSize: 20, locationRestriction: { rectangle: retangulo(centro, raioM) }, ...(token ? { pageToken: token } : {}) }, `${CAMPOS_LUGAR},nextPageToken`);
      } catch (e) {
        erros.push(`${termo}: ${e instanceof Error ? e.message : String(e)}`);
        break;
      }
      for (const p of j.places ?? []) {
        if (!p.location || achados.has(p.id) || p.businessStatus === "CLOSED_PERMANENTLY") continue;
        if ((p.types ?? []).some((t) => TIPOS_FORA.has(t))) continue;
        const d = distanciaM(centro, { lat: p.location.latitude, lng: p.location.longitude });
        if (d > raioM) continue;
        achados.set(p.id, {
          id: p.id,
          nome: (p.displayName?.text ?? "").trim() || "(sem nome)",
          endereco: p.formattedAddress ?? "",
          lat: p.location.latitude,
          lng: p.location.longitude,
          segmento: p.primaryTypeDisplayName?.text ?? p.primaryType ?? "",
          telefone: p.nationalPhoneNumber ?? "",
          site: p.websiteUri ?? "",
          distanciaM: d,
        });
      }
      token = j.nextPageToken;
      if (!token) break;
    }
  }
  return { lugares: [...achados.values()].sort((a, b) => a.distanciaM - b.distanciaM), consultas, erros };
}
