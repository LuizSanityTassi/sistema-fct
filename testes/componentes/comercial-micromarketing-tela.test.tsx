import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { supabaseFalso } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), notFound: () => { throw new Error("não encontrada"); } }));
vi.mock("next/cache", () => ({ unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/auth/session", () => ({ exigirAcesso: async () => ({}) }));
vi.mock("@/app/(app)/micromarketing/actions", () => ({ apagarEmpresa: async () => ({}), apagarVisita: async () => ({}), registrarVisita: async () => ({}), salvarEmpresa: async () => ({}), salvarLocalLoja: async () => ({}), salvarMeta: async () => ({}), buscarEmpresasGoogle: async () => ({}) }));

import EmpresaMicromarketingPage from "@/app/(app)/micromarketing/empresa/[id]/page";

const EMPRESA = "11111111-1111-4111-8111-111111111111";
const visita = (id: string, data: string, foto_path: string | null) => ({ id, empresa_id: EMPRESA, data, criado_em: `${data}T15:00:00Z`, resultado: "conversa", foto_path, proximo_contato: null, lat: null, lng: null, distancia_m: null, falou_com: "", telefone: "", observacao: "", user_nome: "" });

it("visita com foto que não abriu diz isso, e só a que não tem foto aparece como sem foto", async () => {
  const falso = supabaseFalso({
    tabelas: {
      mkt_empresas: [{ id: EMPRESA, branch_id: "l1", nome: "Padaria", segmento: "", endereco: "", etapa: "visitada", origem: "manual", distancia_m: null, lat: null, lng: null, cnpj: null, contato_nome: "", contato_cargo: "", contato_telefone: "", convenio_em: null }],
      mkt_visitas: [visita("v1", "2026-12-10", "l1/a.jpg"), visita("v2", "2026-12-09", "l1/b.jpg"), visita("v3", "2026-12-08", null)],
    },
    rpc: { mkt_lojas_permitidas: () => [{ id: "l1", codigo: "F001", nome: "Centro" }] },
  });
  const abrir = async (links: object) => {
    t.banco = { ...falso, storage: { from: () => ({ createSignedUrls: async () => links }) } };
    const { unmount } = render(await EmpresaMicromarketingPage({ params: Promise.resolve({ id: EMPRESA }), searchParams: Promise.resolve({}) }));
    const visto = { fotos: screen.queryAllByRole("img", { name: /^Foto da visita/ }).length, naoAbriu: screen.queryAllByText("a foto não abriu agora").length, sem: screen.queryAllByText("sem foto").length };
    unmount();
    return visto;
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await abrir({ data: null, error: { message: "timeout" } })).toEqual({ fotos: 0, naoAbriu: 2, sem: 1 });
  // uma das fotos sumiu do arquivo: só ela não abre
  expect(await abrir({ data: [{ path: "l1/a.jpg", signedUrl: "https://arquivos.teste/a.jpg" }, { path: "l1/b.jpg", signedUrl: null, error: "não achei" }], error: null })).toEqual({ fotos: 1, naoAbriu: 1, sem: 1 });
});
