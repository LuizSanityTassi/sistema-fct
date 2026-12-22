// Arquivos que o financeiro recebe. Módulo puro: a tela confere antes de enviar e a ação confere de novo.
import { PLANILHA, type RegraArquivo } from "@/lib/arquivos/regras";

const MB = 1024 * 1024;

/** Relatórios do Omie em Excel, vários por vez. */
export const PLANILHA_OMIE = { ...PLANILHA, maximo: 25 * MB } as const satisfies RegraArquivo;
export const MAX_PLANILHAS_OMIE = 10;

/** Banco do sistema anterior (SQLite) e os .json que vão com ele. 40 MB é o teto da área de chegada (migração 0237). */
export const BANCO_ANTERIOR = { extensoes: [".db", ".sqlite", ".sqlite3", ".json"], maximo: 40 * MB } as const satisfies RegraArquivo;
