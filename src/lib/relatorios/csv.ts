// Geração de CSV compatível com Excel pt-BR: separador ";", decimal com vírgula, BOM UTF-8.
import { formatarData } from "@/lib/formatos";

export type TipoColuna = "texto" | "inteiro" | "numero" | "moeda" | "data";
export type Coluna = { chave: string; titulo: string; tipo?: TipoColuna };
export type Valor = string | number | null | undefined;
export type Linha = Record<string, Valor>;

export type Relatorio = {
  titulo: string;
  colunas: Coluna[];
  linhas: Linha[];
  totais?: Linha;
};

/**
 * O Excel lê como fórmula o texto que começa com =, +, - ou @, venha de quem vier: um apóstrofo na frente mantém como texto. O saldo
 * de horas do ponto ("+1:05") não é fórmula e fica como está.
 */
function texto(t: string): string {
  const seguro = /^[=+\-@\t\r\n]/.test(t) && !/^[+-]\d+:\d{2}$/.test(t) ? `'${t}` : t;
  return /[";\n\r]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

function celula(valor: Valor, tipo: TipoColuna = "texto"): string {
  if (valor === null || valor === undefined || valor === "") return "";
  if (tipo === "data") return formatarData(String(valor));
  const n = typeof valor === "number" || tipo === "texto" ? valor : Number(valor);
  if (typeof n !== "number" || !Number.isFinite(n)) return texto(String(valor));
  return tipo === "moeda" || tipo === "numero" ? n.toFixed(2).replace(".", ",") : String(valor);
}

export function gerarCsv(relatorios: Relatorio[]): string {
  const blocos = relatorios.map((r) => {
    const cab = r.colunas.map((c) => celula(c.titulo)).join(";");
    const corpo = r.linhas.map((l) => r.colunas.map((c) => celula(l[c.chave], c.tipo)).join(";"));
    const tot = r.totais ? [r.colunas.map((c) => celula(r.totais![c.chave], c.tipo)).join(";")] : [];
    return [celula(r.titulo), cab, ...corpo, ...tot].join("\r\n");
  });
  return "﻿" + blocos.join("\r\n\r\n") + "\r\n";
}
