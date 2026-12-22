// Acesso ao banco nos testes. Tudo acontece dentro de uma transação que é desfeita no fim: nada fica gravado.
import { randomUUID } from "node:crypto";
import type { Client, QueryResultRow } from "pg";
import { cliente } from "../../homologacao/banco.mjs";
import { BANCO_TESTES } from "./banco-global";

export type Papel =
  | "admin" | "diretor_geral" | "diretor_comercial" | "coordenadora_financeira" | "coordenadora_rh_dp" | "consultoria" | "coordenadora_marketing"
  | "rh" | "ti" | "financeiro" | "contador" | "coordenador" | "gerente" | "lider_loja" | "manutencao" | "compras" | "diretor_compras" | "marketing" | "usuario" | "relogio";

export type Usuario = { id: string; papel: Papel };
type DadosUsuario = {
  papel: Papel;
  branchId?: string | null;
  employeeId?: string | null;
  regional?: string | null;
  ativo?: boolean;
  adminSistema?: boolean;
  equipeManutencao?: boolean;
  /** Outras filiais que a pessoa vê (user_branch_access). */
  outrasFiliais?: string[];
};

export class Banco {
  constructor(private readonly db: Client) {}

  async linhas<L extends QueryResultRow = QueryResultRow>(sql: string, valores: unknown[] = []): Promise<L[]> {
    return (await this.db.query<L>(sql, valores)).rows;
  }
  /** Primeira coluna da primeira linha. Número grande (bigint, numeric) vem como texto, igual ao driver. */
  async valor<T = unknown>(sql: string, valores: unknown[] = []): Promise<T> {
    const [linha] = await this.linhas(sql, valores);
    return (linha ? Object.values(linha)[0] : undefined) as T;
  }
  async numero(sql: string, valores: unknown[] = []): Promise<number> {
    return Number(await this.valor(sql, valores));
  }
  /** Quantas linhas o comando atingiu (com RLS, alterar o que não se vê não dá erro: atinge zero). */
  async atingiu(sql: string, valores: unknown[] = []): Promise<number> {
    return (await this.db.query(sql, valores)).rowCount ?? 0;
  }

  /** Cria um login e o perfil dele. */
  async usuario(d: DadosUsuario): Promise<Usuario> {
    const id = randomUUID();
    await this.linhas("insert into auth.users (id, email, aud, role) values ($1, $2, 'authenticated', 'authenticated')", [id, `${id}@teste.local`]);
    await this.linhas(
      `update public.profiles set nome = $2, papel = $3::public.app_role, branch_id = $4, employee_id = $5, regional = $6, admin_sistema = admin_sistema or $7, equipe_manutencao = $8, ativo = true where id = $1`,
      [id, `Teste ${d.papel}`, d.papel, d.branchId ?? null, d.employeeId ?? null, d.regional ?? null, !!d.adminSistema, !!d.equipeManutencao],
    );
    if (d.ativo === false) await this.linhas("update public.profiles set ativo = false where id = $1", [id]);
    for (const f of d.outrasFiliais ?? []) await this.linhas("insert into public.user_branch_access (user_id, branch_id) values ($1, $2)", [id, f]);
    return { id, papel: d.papel };
  }

  /** Cria uma empresa e devolve o id. */
  async empresa(nome = `Empresa ${randomUUID().slice(0, 8)}`): Promise<string> {
    return this.valor("insert into public.organizations (razao_social, nome_fantasia) values ($1, $1) returning id", [nome]);
  }
  async filial(o: { codigo?: string; empresa?: string; regional?: string | null; ativo?: boolean } = {}): Promise<string> {
    const codigo = o.codigo ?? `T${randomUUID().slice(0, 5)}`;
    return this.valor("insert into public.branches (organization_id, codigo, nome, regional, ativo) values ($1, $2, $3, $4, $5) returning id", [
      o.empresa ?? (await this.empresa()), codigo, `Loja ${codigo}`, o.regional ?? null, o.ativo ?? true,
    ]);
  }
  async funcionario(o: { branchId: string; nome?: string; cargo?: string; status?: string }): Promise<string> {
    return this.valor("insert into public.employees (branch_id, nome, matricula, cargo, status) values ($1, $2, $3, $4, $5::public.employee_status) returning id", [
      o.branchId, o.nome ?? "Pessoa de teste", randomUUID().slice(0, 8), o.cargo ?? "Atendente", o.status ?? "ativo",
    ]);
  }

  /**
   * Roda como a pessoa rodaria pela API: papel `authenticated` e as regras de acesso (RLS) valendo. `null` = sem login (anon),
   * "servico" = chave de serviço. Se der erro, só o que foi feito aqui dentro é desfeito e o erro segue para o teste.
   */
  async como<T>(quem: Usuario | null | "servico", fn: (db: Banco) => Promise<T>): Promise<T> {
    const papel = quem === null ? "anon" : quem === "servico" ? "service_role" : "authenticated";
    const claims = typeof quem === "object" && quem ? { sub: quem.id, role: papel, aud: "authenticated" } : { role: papel };
    await this.linhas("savepoint como");
    try {
      await this.linhas("select set_config('request.jwt.claims', $1, true), set_config('role', $2, true)", [JSON.stringify(claims), papel]);
      const r = await fn(this);
      await this.linhas("select set_config('request.jwt.claims', '', true), set_config('role', 'none', true)");
      await this.linhas("release savepoint como");
      return r;
    } catch (e) {
      await this.linhas("rollback to savepoint como");
      throw e;
    }
  }
}

/** Abre uma transação, entrega para o teste e SEMPRE desfaz. */
export async function emTransacao<T>(fn: (db: Banco) => Promise<T>): Promise<T> {
  const db = cliente(BANCO_TESTES) as Client;
  await db.connect();
  try {
    await db.query("begin");
    return await fn(new Banco(db));
  } finally {
    await db.query("rollback").catch(() => {});
    await db.end().catch(() => {});
  }
}

/** Conexão à parte, para provar o que acontece com duas pessoas ao mesmo tempo. Quem usa apaga o que gravar. */
export async function conexao(): Promise<{ db: Banco; fechar: () => Promise<void> }> {
  const db = cliente(BANCO_TESTES) as Client;
  await db.connect();
  return { db: new Banco(db), fechar: () => db.end() };
}
