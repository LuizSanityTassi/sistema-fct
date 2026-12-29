import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ admin: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => estado.admin }));

import { ROTINAS } from "@/lib/robos/rotinas";
import { entrarRobo } from "@/lib/seguranca/cron";

const DA_VERCEL = "segredo-da-vercel-para-o-teste";
const DO_BANCO = "b".repeat(64);
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

const usar = (o: Partial<Opcoes> = {}) => {
  estado.admin = supabaseFalso({ tabelas: { sistema_config: [{ chave: "vendas_hoje_token", valor: { hash: hash(DO_BANCO) } }] }, ...o });
};
const entrar = async (senha: string | null, peloBanco = false) => {
  const r = await entrarRobo(new Request("https://portal.teste/api/cron/x", senha === null ? {} : { headers: { authorization: `Bearer ${senha}` } }), { peloBanco });
  return r.recusa ? r.recusa.status : "entrou";
};

describe("porta de entrada dos robôs", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", DA_VERCEL);
    usar();
  });

  it("a Vercel entra em qualquer rota; o banco, só nas que ele chama", async () => {
    expect([await entrar(DA_VERCEL), await entrar(DA_VERCEL, true)]).toEqual(["entrou", "entrou"]);
    expect([await entrar(DO_BANCO), await entrar(DO_BANCO, true)]).toEqual([401, "entrou"]);
  });

  it("senha errada, curta ou ausente não entra", async () => {
    for (const s of [null, "", "x", "c".repeat(64), hash(DO_BANCO)]) expect([await entrar(s), await entrar(s, true)]).toEqual([401, 401]);
  });

  it("sem o segredo no servidor, só o banco entra", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect([await entrar(DA_VERCEL), await entrar(""), await entrar(DO_BANCO, true)]).toEqual([503, 503, "entrou"]);
  });

  it("se não der para conferir a senha do banco, responde indisponível em vez de senha errada", async () => {
    usar({ falhar: (c) => (c.tabela === "sistema_config" ? "banco fora do ar" : undefined) });
    expect(await entrar(DO_BANCO, true)).toBe(503);
    estado.admin = null;
    expect(await entrar(DA_VERCEL)).toBe(503);
  });

  it("toda rota de robô começa por esta porta e tem nome na lista de rotinas", () => {
    const rotas = readdirSync("src/app/api/cron");
    // a continuação da conciliação registra a rodada em nome de "conciliacao": não é um robô à parte
    expect(rotas.filter((r) => r !== "conciliacao-continua").toSorted()).toEqual(Object.keys(ROTINAS).toSorted());
    for (const r of rotas) expect(readFileSync(`src/app/api/cron/${r}/route.ts`, "utf8"), r).toMatch(/export async function GET\(req: Request\) \{\r?\n {2}const \{ admin, recusa \} = await entrarRobo\(req(, \{ peloBanco: true \})?\);\r?\n {2}if \(recusa\) return recusa;/);
  });
});
