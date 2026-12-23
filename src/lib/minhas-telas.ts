// Favoritos e últimos acessos de cada pessoa. Ficam no navegador (localStorage), numa chave por login: quem divide o computador
// da loja não vê os atalhos do colega. Guarda só o endereço da tela; o nome e a permissão vêm do menu na hora de mostrar.
import { itemDaRota, podeAcessar, type NavItem } from "@/lib/nav";
import type { AppRole } from "@/lib/roles";

export type TipoAtalho = "favoritos" | "recentes";
export const MAXIMO: Record<TipoAtalho, number> = { favoritos: 12, recentes: 8 };
export const EVENTO_ATALHOS = "fct:atalhos";
export const chaveAtalhos = (tipo: TipoAtalho, usuario: string) => `fct.${tipo}.${usuario}`;

/** Lê a lista guardada; conteúdo estragado vira lista vazia. */
export function lerLista(texto: string | null): string[] {
  try {
    const v: unknown = JSON.parse(texto ?? "[]");
    return Array.isArray(v) ? [...new Set(v.filter((h): h is string => typeof h === "string" && h.startsWith("/")))] : [];
  } catch {
    return [];
  }
}

/** Coloca a tela no começo dos últimos acessos, sem repetir. */
export const comRecente = (lista: string[], href: string) => [href, ...lista.filter((h) => h !== href)].slice(0, MAXIMO.recentes);
/** Marca ou desmarca o favorito; os novos entram no fim, para a ordem não mudar sozinha. */
export const alternarFavorito = (lista: string[], href: string) => (lista.includes(href) ? lista.filter((h) => h !== href) : [...lista, href].slice(-MAXIMO.favoritos));

export type Quem = { papel: AppRole; telasExtras?: readonly string[]; bloqueios?: readonly string[] };

/** As telas da lista que ainda existem no menu e que a pessoa continua podendo abrir. */
export const telasDaLista = (lista: string[], quem: Quem): NavItem[] =>
  lista.flatMap((href) => {
    const item = itemDaRota(href);
    return item && item.href === href && podeAcessar(quem.papel, href, quem.telasExtras, quem.bloqueios) ? [item] : [];
  });

/** Tela que entra nos últimos acessos e pode ser favorita: a do menu (ou aba) a que o endereço pertence. */
export const telaParaAtalho = (pathname: string) => itemDaRota(pathname)?.href;
