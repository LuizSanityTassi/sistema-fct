"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Upload } from "lucide-react";
import { ErroFormulario, SelectNativo } from "@/components/form/campo";
import { Painel } from "@/components/layout/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { acharCabecalho, detectarColunas, lerArquivo, maiorPlanilha, nomesColunas, problemasValidacao, resumoValidacao, validarBase, type ArquivoLido, type BaseValidada, type Colunas } from "@/lib/estoque/importar";
import { cn } from "@/lib/utils";
import { criarAuditoriaEstoque } from "../actions";

type Loja = { id: string; codigo: string; nome: string };
const CAMPOS: { k: keyof Colunas; rotulo: string }[] = [
  { k: "b", rotulo: "Código de barras *" },
  { k: "d", rotulo: "Descrição" },
  { k: "q", rotulo: "Estoque no sistema" },
  { k: "c", rotulo: "Código interno" },
  { k: "s", rotulo: "Setor / grupo" },
];

export function NovaAuditoriaEstoqueForm({ lojas }: { lojas: Loja[] }) {
  const router = useRouter();
  const [filial, setFilial] = useState(lojas.length === 1 ? lojas[0].id : "");
  const [setor, setSetor] = useState("");
  const [modo, setModo] = useState<"cega" | "assistida">("cega");
  const [arquivo, setArquivo] = useState<ArquivoLido | null>(null);
  const [planilha, setPlanilha] = useState("");
  const [cabecalho, setCabecalho] = useState(0);
  const [colunas, setColunas] = useState<Colunas>({ b: -1, d: -1, q: -1, c: -1, s: -1 });
  const [validada, setValidada] = useState<BaseValidada | null>(null);
  const [erro, setErro] = useState("");
  const [lendo, setLendo] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [pendente, iniciar] = useTransition();
  const inputArquivo = useRef<HTMLInputElement>(null);

  const linhas = useMemo(() => (arquivo && planilha ? (arquivo.planilhas[planilha] ?? []) : []), [arquivo, planilha]);
  const nomes = useMemo(() => nomesColunas(linhas, cabecalho), [linhas, cabecalho]);

  function escolherPlanilha(lido: ArquivoLido, nome: string) {
    const ls = lido.planilhas[nome] ?? [];
    const h = acharCabecalho(ls);
    setPlanilha(nome);
    setCabecalho(h);
    setColunas(detectarColunas(ls, h));
    setValidada(null);
  }

  async function ler(f: File) {
    setErro("");
    setLendo(true);
    try {
      const lido = await lerArquivo(f);
      setArquivo(lido);
      escolherPlanilha(lido, maiorPlanilha(lido.planilhas));
    } catch (e) {
      setErro("Não consegui ler o arquivo: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setLendo(false);
    }
  }

  function validar() {
    setErro("");
    if (colunas.b < 0 && colunas.c < 0) {
      setErro("Escolha pelo menos a coluna do código de barras (ou a do código interno).");
      return;
    }
    const v = validarBase(linhas, cabecalho, colunas);
    if (!v) {
      setErro("Nenhum produto encontrado com essas colunas. Confira a linha do cabeçalho e as colunas.");
      return;
    }
    setValidada(v);
  }

  function criar() {
    if (!validada || !arquivo) return;
    if (!filial) {
      setErro("Escolha a filial.");
      return;
    }
    setErro("");
    iniciar(async () => {
      const r = await criarAuditoriaEstoque({
        branchId: filial,
        setor,
        modo,
        arquivo: arquivo.nome,
        hash: arquivo.hash,
        temEstoque: validada.temEstoque,
        temSetor: validada.temSetor,
        validacao: validada.validacao,
        produtos: validada.produtos,
        estoque: validada.estoque,
      });
      if (r.erro || !r.id) setErro(r.erro ?? "Não foi possível criar a auditoria.");
      else router.push(`/auditoria/estoque/contagem/${r.id}?nova=1`);
    });
  }

  const v = validada?.validacao;
  const problemas = v ? problemasValidacao(v) : 0;

  return (
    <div className="grid gap-4">
      <ErroFormulario mensagem={erro} />

      <Painel titulo="1. Dados da auditoria">
        <div className="grid gap-4 border-t p-5 md:grid-cols-2">
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Filial *</span>
            <SelectNativo value={filial} onChange={(e) => setFilial(e.target.value)}>
              {lojas.length !== 1 && <option value="">Selecione a filial</option>}
              {lojas.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.codigo} — {l.nome}
                </option>
              ))}
            </SelectNativo>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Setor / área (opcional)</span>
            <Input value={setor} onChange={(e) => setSetor(e.target.value)} maxLength={80} placeholder="Ex.: Loja inteira, Perfumaria, Depósito" />
          </label>
          <fieldset className="grid gap-2 md:col-span-2">
            <legend className="mb-1 text-sm font-medium">Tipo de auditoria</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["cega", "Auditoria cega (recomendado)", "A equipe não vê o estoque da Trier. Só quem audita vê o resultado antes de finalizar."],
                  ["assistida", "Auditoria assistida", "Todos veem sistema × contado × diferença enquanto contam."],
                ] as const
              ).map(([valor, titulo, dica]) => (
                <label key={valor} className={cn("cursor-pointer rounded-lg border p-3 text-sm transition-colors", modo === valor ? "border-fct-tinta bg-fct-tinta/5" : "hover:bg-muted/50")}>
                  <input type="radio" name="modo" value={valor} checked={modo === valor} onChange={() => setModo(valor)} className="sr-only" />
                  <span className="font-medium">{titulo}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{dica}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </Painel>

      <Painel titulo="2. Arquivo de estoque da Trier" descricao="Aceita .xlsx, .xls, .ods, .csv e .txt com a coluna do código de barras (ou do código interno). Com a coluna do estoque, compara contado × sistema. Com setor ou grupo, mostra o progresso por setor.">
        <div className="border-t p-5">
          <button
            type="button"
            onClick={() => inputArquivo.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setArrastando(true);
            }}
            onDragLeave={() => setArrastando(false)}
            onDrop={(e) => {
              e.preventDefault();
              setArrastando(false);
              const f = e.dataTransfer.files[0];
              if (f) void ler(f);
            }}
            className={cn("flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-sm transition-colors", arrastando ? "border-primary bg-primary/5" : "hover:bg-muted/50")}
          >
            {arquivo ? <FileSpreadsheet className="size-6 text-muted-foreground" aria-hidden /> : <Upload className="size-6 text-muted-foreground" aria-hidden />}
            <span className="font-medium">{lendo ? "Lendo o arquivo…" : arquivo ? arquivo.nome : "Clique aqui ou arraste o arquivo"}</span>
            {arquivo && <span className="text-xs text-muted-foreground">Clique para trocar de arquivo</span>}
          </button>
          <input
            ref={inputArquivo}
            type="file"
            accept=".csv,.txt,.xls,.xlsx,.ods"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void ler(f);
              e.target.value = "";
            }}
          />
        </div>
      </Painel>

      {arquivo && !validada && (
        <Painel titulo="3. Confira as colunas" descricao={`${arquivo.nome}: ${Math.max(0, linhas.length - cabecalho - 1).toLocaleString("pt-BR")} linhas abaixo do cabeçalho. Ajuste se a detecção automática errou.`}>
          <div className="grid gap-4 border-t p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Planilha</span>
                <SelectNativo value={planilha} onChange={(e) => escolherPlanilha(arquivo, e.target.value)}>
                  {Object.keys(arquivo.planilhas).map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </SelectNativo>
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Linha do cabeçalho</span>
                <Input
                  type="number"
                  min={1}
                  value={cabecalho + 1}
                  onChange={(e) => {
                    const h = Math.max(0, (Number(e.target.value) || 1) - 1);
                    setCabecalho(h);
                    setColunas(detectarColunas(linhas, h));
                  }}
                />
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {CAMPOS.map(({ k, rotulo }) => (
                <label key={k} className="grid gap-1 text-sm">
                  <span className="font-medium">{rotulo}</span>
                  <SelectNativo value={colunas[k]} onChange={(e) => setColunas({ ...colunas, [k]: Number(e.target.value) })}>
                    <option value={-1}>— nenhuma —</option>
                    {nomes.map((n, i) => (
                      <option key={i} value={i}>
                        {n}
                      </option>
                    ))}
                  </SelectNativo>
                </label>
              ))}
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th className="px-2 py-1.5">Cód. barras</th>
                    <th className="px-2 py-1.5">Descrição</th>
                    <th className="px-2 py-1.5 text-right">Estoque</th>
                    <th className="px-2 py-1.5">Cód. interno</th>
                    <th className="px-2 py-1.5">Setor</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.slice(cabecalho + 1, cabecalho + 9).map((x, i) => (
                    <tr key={i} className="border-t">
                      {(["b", "d", "q", "c", "s"] as const).map((k) => (
                        <td key={k} className={cn("px-2 py-1", k === "q" && "text-right tabular-nums")}>
                          {colunas[k] >= 0 ? (x[colunas[k]] ?? "") : ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end">
              <Button type="button" onClick={validar}>
                Validar arquivo
              </Button>
            </div>
          </div>
        </Painel>
      )}

      {validada && v && (
        <Painel titulo={problemas ? "4. Arquivo validado, com avisos" : "4. Arquivo validado"}>
          <div className="grid gap-3 border-t p-5 text-sm">
            <ul className="grid gap-1">
              {resumoValidacao(v).map((l, i) => (
                <li key={i} className={cn(l.tom === "aviso" && "text-amber-800 dark:text-amber-300", l.tom === "info" && "text-muted-foreground")}>
                  {l.tom === "ok" ? "✓ " : l.tom === "aviso" ? "⚠ " : "· "}
                  {l.texto}
                </li>
              ))}
            </ul>
            {problemas > 0 && (
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer font-medium">Ver os problemas</summary>
                <Problemas titulo="Códigos de barras repetidos" linhas={v.dupOutro.map((x) => [x.ean, x.linha, x.desc, x.dono])} colunas={["EAN", "Linha", "Produto da linha", "Ficou com"]} />
                <Problemas titulo="Sem código de barras" linhas={v.semBarra.map((x) => [x.linha, x.code, x.desc])} colunas={["Linha", "Código", "Produto"]} />
                <Problemas titulo="Estoque inválido" linhas={v.estoqueInvalido.map((x) => [x.linha, x.desc, x.valor])} colunas={["Linha", "Produto", "Valor"]} />
                <Problemas titulo="Estoque negativo" linhas={v.estoqueNeg.map((x) => [x.linha, x.desc, x.valor])} colunas={["Linha", "Produto", "Estoque"]} />
                <Problemas titulo="Produto em mais de uma linha" linhas={v.multiLinha.map((x) => [x.linha, x.code, x.desc])} colunas={["Linha", "Código", "Produto"]} />
              </details>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setValidada(null)} disabled={pendente}>
                Voltar às colunas
              </Button>
              <Button type="button" size="lg" onClick={criar} disabled={pendente || !filial}>
                {pendente ? "Criando…" : "Criar auditoria"}
              </Button>
            </div>
          </div>
        </Painel>
      )}
    </div>
  );
}

function Problemas({ titulo, linhas, colunas }: { titulo: string; linhas: (string | number)[][]; colunas: string[] }) {
  if (!linhas.length) return null;
  return (
    <div className="mt-3">
      <h3 className="text-xs font-semibold">
        {titulo} ({linhas.length.toLocaleString("pt-BR")})
      </h3>
      <div className="mt-1 max-h-52 overflow-auto rounded border">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-muted text-left">
            <tr>
              {colunas.map((c) => (
                <th key={c} className="px-2 py-1">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.slice(0, 300).map((l, i) => (
              <tr key={i} className="border-t">
                {l.map((c, j) => (
                  <td key={j} className="px-2 py-1">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
