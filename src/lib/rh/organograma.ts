// Organograma (item 6 de "faz os 6 em ordem", 04/12/2026 — ação "Validar organograma" do plano da NGV). A árvore é
// uma lista plana na ordem de exibição (pré-ordem): cada caixa aponta para a caixa de cima (pai). Puro, sem banco.

export type PessoaOrg = { id: string; nome: string; cargo?: string | null; filial?: string | null };
export type NoOrg = { id: string; pai: string | null; titulo: string; pessoas: PessoaOrg[] };

export const MAX_NOS = 1000;
export const MAX_TITULO = 120;

export const novoId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

export function filhosPorPai(nos: NoOrg[]) {
  const m = new Map<string | null, NoOrg[]>();
  for (const n of nos) m.set(n.pai, [...(m.get(n.pai) ?? []), n]);
  return m;
}

export function profundidades(nos: NoOrg[]) {
  const porId = new Map(nos.map((n) => [n.id, n]));
  const prof = new Map<string, number>();
  const calc = (n: NoOrg, guarda = 0): number => {
    const ja = prof.get(n.id);
    if (ja !== undefined) return ja;
    const pai = n.pai ? porId.get(n.pai) : undefined;
    const p = pai && guarda < MAX_NOS ? calc(pai, guarda + 1) + 1 : 0;
    prof.set(n.id, p);
    return p;
  };
  for (const n of nos) calc(n);
  return prof;
}

/** Fim (exclusivo) do bloco da caixa i na lista: ela e todas as de baixo dela. */
export function fimDaSubarvore(nos: NoOrg[], i: number) {
  const dentro = new Set([nos[i].id]);
  let j = i + 1;
  while (j < nos.length && nos[j].pai !== null && dentro.has(nos[j].pai!)) {
    dentro.add(nos[j].id);
    j++;
  }
  return j;
}

/** Reordena em pré-ordem (pai antes dos filhos, irmãos na ordem em que aparecem). Caixas soltas vão para a raiz. */
export function emPreOrdem(nos: NoOrg[]): NoOrg[] {
  const ids = new Set(nos.map((n) => n.id));
  const limpos = nos.map((n) => (n.pai && (!ids.has(n.pai) || n.pai === n.id) ? { ...n, pai: null } : n));
  const filhos = filhosPorPai(limpos);
  const out: NoOrg[] = [];
  const visto = new Set<string>();
  const visitar = (n: NoOrg) => {
    if (visto.has(n.id)) return;
    visto.add(n.id);
    out.push(n);
    for (const f of filhos.get(n.id) ?? []) visitar(f);
  };
  for (const r of filhos.get(null) ?? []) visitar(r);
  // ciclo (a → b → a): nenhum chega pela raiz; solta na raiz
  for (const n of limpos) if (!visto.has(n.id)) visitar({ ...n, pai: null });
  return out;
}

/** Confere a árvore antes de salvar. Devolve a frase do problema ou null. */
export function validarOrganograma(nos: NoOrg[]): string | null {
  if (!nos.length) return "O organograma está vazio.";
  if (nos.length > MAX_NOS) return `O organograma passa de ${MAX_NOS} caixas.`;
  const ids = new Set<string>();
  for (const n of nos) {
    if (!n.id || ids.has(n.id)) return "Caixas com identificação repetida.";
    ids.add(n.id);
  }
  for (const n of nos) {
    const t = n.titulo.trim();
    if (!t) return "Toda caixa precisa de um título (cargo ou área). Apague as caixas vazias.";
    if (t.length > MAX_TITULO) return `Título com mais de ${MAX_TITULO} letras: "${t.slice(0, 30)}…".`;
    if (n.pai && !ids.has(n.pai)) return `"${t}" está ligada a uma caixa que não existe.`;
  }
  // ciclo
  const porId = new Map(nos.map((n) => [n.id, n]));
  for (const n of nos) {
    let p = n.pai;
    for (let passos = 0; p; passos++) {
      if (p === n.id || passos > nos.length) return `"${n.titulo.trim()}" ficou embaixo dela mesma.`;
      p = porId.get(p)?.pai ?? null;
    }
  }
  return null;
}

/** Limpa o que vem da tela: títulos aparados, pessoas sem repetir na mesma caixa. */
export function normalizar(nos: NoOrg[]): NoOrg[] {
  return emPreOrdem(
    nos.map((n) => {
      const vistos = new Set<string>();
      return {
        id: String(n.id),
        pai: n.pai ? String(n.pai) : null,
        titulo: String(n.titulo ?? "").replace(/\s+/g, " ").trim(),
        pessoas: (Array.isArray(n.pessoas) ? n.pessoas : []).filter((p) => p && typeof p.id === "string" && !vistos.has(p.id) && vistos.add(p.id)).map((p) => ({ id: p.id, nome: String(p.nome ?? ""), cargo: p.cargo ?? null, filial: p.filial ?? null })),
      };
    }),
  );
}

export type Cobertura = { naArvore: Set<string>; repetidos: Map<string, string[]> };

/** Quem está no organograma e quem aparece em mais de uma caixa. */
export function cobertura(nos: NoOrg[]): Cobertura {
  const onde = new Map<string, string[]>();
  for (const n of nos) for (const p of n.pessoas) onde.set(p.id, [...(onde.get(p.id) ?? []), n.titulo]);
  return { naArvore: new Set(onde.keys()), repetidos: new Map([...onde].filter(([, t]) => t.length > 1)) };
}
