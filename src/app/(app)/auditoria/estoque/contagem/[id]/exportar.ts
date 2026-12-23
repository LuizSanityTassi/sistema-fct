// Excel da auditoria de estoque (no navegador): resumo, divergências, não contados, não cadastrados, recontagem,
// todos e o histórico, cada um numa aba.
import { acaoDe, dataHora, duracao, linhasResultado, ROTULO_ACAO, ROTULO_SITUACAO, resumo, textoHistorico, type Base, type Contagem, type FiltroResultado } from "@/lib/estoque/motor";
import { hojeBrasil } from "@/lib/validacao/datas";
import type { Meta } from "./loja";

export function nomeArquivo(meta: Meta) {
  return ("auditoria-estoque-" + meta.filial + "-" + meta.codigo + "-" + hojeBrasil()).replace(/[^\w-]+/g, "_");
}

export async function exportarExcel(meta: Meta, base: Base, S: Contagem, veEstoque: boolean) {
  const XLSX = await import("xlsx");
  const s = resumo(base, S);
  const wb = XLSX.utils.book_new();
  const linhas = (f: FiltroResultado) =>
    linhasResultado(base, S, { filtro: f, ordem: "status" }).map((r) => ({
      Código: r.code,
      "Código de barras": r.barcode,
      Descrição: r.desc,
      Setor: r.setor,
      ...(veEstoque ? { "Estoque Trier": r.expected } : {}),
      "1ª contagem": r.rec ? r.rec.first : null,
      Recontagem: r.rec ? r.rec.second : null,
      "Físico final": r.aud ? r.fc : null,
      ...(veEstoque ? { Diferença: r.aud ? r.diff : null } : {}),
      Status: ROTULO_SITUACAO[r.st],
      Situação: r.st === "naocad" ? "Não cadastrado" : !r.aud ? "Não auditado" : r.fc === 0 ? "Contado como zero" : "Contado",
      "Contado por": r.quem,
    }));
  const resumoAoa: (string | number | null)[][] = [
    ["RELATÓRIO DE AUDITORIA DE ESTOQUE"],
    [],
    ["Filial", meta.filial],
    ["Código da auditoria", meta.codigo],
    ["Responsável", meta.criadoPor ?? ""],
    ["Auditores", Object.keys(S.equipe).join(", ")],
    ["Setor", meta.setor ?? ""],
    ["Tipo", meta.modo === "cega" ? "Auditoria cega" : "Auditoria assistida"],
    ["Início", dataHora(S.inicio)],
    ["Final", S.fim ? dataHora(S.fim) : "(em andamento)"],
    ["Duração", S.inicio ? duracao((S.fim || Date.now()) - S.inicio).texto : ""],
    ["Arquivo Trier", meta.arquivo ?? ""],
    ["Identificação do arquivo", meta.hash ?? ""],
    ["Exportado em", dataHora(Date.now())],
    [],
    ["Produtos na base", s.base],
    ["Produtos contados", s.auditados],
    ...(veEstoque
      ? [
          ["Sem divergência", s.ok],
          ["Com divergência", s.diverg],
          ["  Faltas", s.falta],
          ["  Sobras", s.sobra],
        ]
      : []),
    ["Não contados", s.naoAud],
    ["Contados como zero", s.zero],
    ["Não cadastrados", s.naoCad],
    ["Unidades contadas", s.unidades],
    [],
    ["Auditor", "Lançamentos", "Unidades"],
    ...Object.entries(S.equipe).map(([u, x]) => [u, x.leituras, x.unidades]),
  ];
  const ws0 = XLSX.utils.aoa_to_sheet(resumoAoa);
  ws0["!cols"] = [{ wch: 26 }, { wch: 40 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, ws0, "Resumo");
  const aba = (rows: Record<string, unknown>[]) => {
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Descrição: "(nenhum item)" }]);
    ws["!cols"] = [{ wch: 10 }, { wch: 18 }, { wch: 44 }, { wch: 14 }, { wch: 12 }, { wch: 11 }, { wch: 11 }, { wch: 11 }, { wch: 10 }, { wch: 14 }, { wch: 18 }, { wch: 30 }];
    return ws;
  };
  if (veEstoque) XLSX.utils.book_append_sheet(wb, aba(linhas("divergentes")), "Divergências");
  XLSX.utils.book_append_sheet(wb, aba(linhas("nao")), "Não contados");
  XLSX.utils.book_append_sheet(wb, aba(linhas("naocad")), "Não cadastrados");
  if (Object.keys(S.recount).length) XLSX.utils.book_append_sheet(wb, aba(linhas("recontagem")), "Recontagem");
  XLSX.utils.book_append_sheet(wb, aba(linhas("todos")), "Todos");
  const hist = S.log
    .slice()
    .sort((a, b) => a.t - b.t)
    .map((e) => {
      const k = acaoDe(e);
      return { "Data/hora": dataHora(e.t), Auditor: e.user, Ação: ROTULO_ACAO[k], Descrição: textoHistorico(e), Código: e.code || "", Qtd: k === "evento" ? null : e.d, Antes: e.antes ?? null, Depois: e.depois ?? null, Motivo: [e.motivo, e.obs].filter(Boolean).join(" — "), Desfeito: e.desfeito ? "sim" : "" };
    });
  const wsh = XLSX.utils.json_to_sheet(hist.length ? hist : [{ Descrição: "(vazio)" }]);
  wsh["!cols"] = [{ wch: 19 }, { wch: 14 }, { wch: 14 }, { wch: 60 }, { wch: 16 }, { wch: 6 }, { wch: 6 }, { wch: 6 }, { wch: 30 }, { wch: 8 }];
  XLSX.utils.book_append_sheet(wb, wsh, "Histórico");
  XLSX.writeFile(wb, nomeArquivo(meta) + ".xlsx");
}
