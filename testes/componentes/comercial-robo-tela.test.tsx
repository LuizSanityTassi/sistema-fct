import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/auth/session", () => ({ exigirAcesso: async () => ({}) }));
vi.mock("@/lib/integracoes/segredos", () => ({ credenciaisTrier: async () => ({ usuario: "u", senha: "s" }), motivoSemTrier: () => "" }));
vi.mock("@/app/(app)/vendas/robo/actions", () => ({ buscarVendasAgora: async () => ({}), relerVendas: async () => ({}) }));

import RoboVendasPage from "@/app/(app)/vendas/robo/page";

const guardada = (id: string, extra: Linha): Linha => ({ id, relatorio: "filiais", status: "ok", parcial: false, erro: null, lido_em: null, arquivo_b64: "x", coletado_em: "2026-12-22T06:30:00Z", ...extra });
const abrir = async (coletas: Linha[], o: Opcoes = {}) => {
  t.banco = supabaseFalso({ tabelas: { vendas_coletas: coletas, vendas_filial_dia: [{ data: "2025-01-01" }] }, ...o });
  render(await RoboVendasPage());
};

describe("Robô de vendas: o que veio e não pôde ser lido", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

  it("diz quantos são, desde quando e por quê, mesmo fora das 40 últimas buscas", async () => {
    const lidas = Array.from({ length: 45 }, (_, i) => guardada(`l${i}`, { de: "2026-12-20", ate: "2026-12-20", relatorio: "grupos", lido_em: "x", coletado_em: `2026-12-22T07:${String(i).padStart(2, "0")}:00Z` }));
    await abrir([guardada("a", { de: "2026-12-03", ate: "2026-12-03", erro: "leitura: não achei a coluna" }), guardada("b", { de: "2026-12-10", ate: "2026-12-10" }), ...lidas]);
    expect(screen.getByRole("status").textContent).toMatch(/2 relatórios vieram do Trier e não puderam ser lidos: o mais antigo é Vendas por data, por filial, de 03\/12\/2026 \(não achei a coluna\)/);
  });
  it("já resolvido por outra busca, ou de hoje (o robô busca de novo em 10 minutos), não aparece", async () => {
    await abrir([
      guardada("a", { de: "2026-12-03", ate: "2026-12-03" }),
      guardada("b", { de: "2026-12-03", ate: "2026-12-03", lido_em: "x", coletado_em: "2026-12-22T09:30:00Z" }),
      guardada("c", { de: "2026-12-22", ate: "2026-12-22", parcial: true }),
    ]);
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("não conseguir conferir é avisado, e não vira 'está tudo lido'", async () => {
    await abrir([guardada("a", { de: "2026-12-03", ate: "2026-12-03" })], { falhar: (c) => (c.filtros.some((f) => f.startsWith("arquivo_b64")) ? "banco fora do ar" : undefined) });
    expect(document.body.textContent).toMatch(/as buscas que ficaram sem ler/);
  });
});
