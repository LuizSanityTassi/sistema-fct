import { describe, expect, it, vi } from "vitest";
import { emTransacao, type Papel } from "../apoio/banco";

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => null }));

import { veFuncionarios } from "@/lib/data/filiais";
import { papelEfetivo } from "@/lib/roles";

describe("quantos funcionários a lista de filiais mostra", () => {
  it.each<Papel>(["admin", "rh", "ti", "financeiro", "coordenador", "gerente", "lider_loja", "diretor_compras"])("para %s, a tela só diz zero onde o banco deixa ver os funcionários", (papel) =>
    emTransacao(async (db) => {
      const lojas = [
        { id: await db.filial({ regional: "Sul" }), regional: "Sul" },
        { id: await db.filial({ regional: "Serra" }), regional: "Serra" },
      ];
      for (const l of lojas) await db.funcionario({ branchId: l.id });
      const pessoa = await db.usuario({ papel, branchId: papel === "coordenador" ? null : lojas[0].id, regional: papel === "coordenador" ? "Serra" : null });
      const noBanco = await db.como(pessoa, async (c) => (await c.linhas<{ branch_id: string }>("select branch_id from public.branch_employee_counts where branch_id = any($1)", [lojas.map((l) => l.id)])).map((l) => l.branch_id));
      const quem = { papel: papelEfetivo(papel), branchId: papel === "coordenador" ? null : lojas[0].id, regional: papel === "coordenador" ? "Serra" : null };
      expect(lojas.filter((l) => veFuncionarios(quem, l)).map((l) => l.id)).toEqual(lojas.filter((l) => noBanco.includes(l.id)).map((l) => l.id));
    }),
  );
});
