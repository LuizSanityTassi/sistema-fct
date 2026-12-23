import { beforeEach, describe, expect, it, vi } from "vitest";
import { entrar, EU, formulario, LOJA, OUTRA_PESSOA } from "./operacoes-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown, omie: [] as string[] }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${decodeURIComponent(para)}`);
  },
}));
vi.mock("@/lib/sangrias/envio-omie", async (original) => ({
  ...(await original<object>()),
  enviarSangriasAoOmie: async (_: unknown, ids: string[]) => (t.omie.push("omie"), new Map(ids.map((id) => [id, { tipo: "lancada", codigo: "1" }]))),
  vincularSangriaAoOmie: async () => (t.omie.push("omie"), { tipo: "ja_estava", codigo: "1" }),
}));

import * as comprovantes from "@/app/(app)/comprovantes/actions";
import * as filiais from "@/app/(app)/filiais/actions";
import * as documentos from "@/app/(app)/filiais/documentos-actions";
import * as sangrias from "@/app/(app)/sangrias/actions";
import { SEM_PERMISSAO } from "@/lib/auth/session";
import { PAPEIS, papelEfetivo, type AppRole } from "@/lib/roles";
import { hojeBrasil } from "@/lib/validacao/datas";

const EMPRESA = "00000000-0000-4000-8000-0000000000b1";
const VENDA = "00000000-0000-4000-8000-0000000000c1";
const SANGRIA = "00000000-0000-4000-8000-0000000000d1";
const CONFERIDA = "00000000-0000-4000-8000-0000000000d2";
const CONTA = "00000000-0000-4000-8000-0000000000e1";

const hoje = hojeBrasil();
const anexo = (pasta: string) => [{ caminho: `${pasta}/foto.jpg`, nome: "foto.jpg", mime: "image/jpeg", tamanho: 10 }];
const venda = { branch_id: LOJA, tipo: "crediario", cliente: "Cliente de teste", valor: "10,00", parcelas: "1", data_compra: hoje };
const sangria = { branch_id: LOJA, conta_id: CONTA, valor: "10,00", data_retirada: hoje, data_deposito: hoje };
const loja = { organization_id: EMPRESA, codigo: "T01", nome: "Loja de teste" };

const OPERACOES = "Operações";
const FINANCEIRO = "Financeiro";
const QUEM_CONFERE: AppRole[] = ["admin", "financeiro"];
/** Quem abre a tela da loja. Entre eles, quem grava em qual loja continua sendo decidido pelo banco (RLS). */
const LOJA_COMPROVANTES: AppRole[] = ["admin", "financeiro", "contador", "coordenador", "gerente", "usuario"];
const LOJA_SANGRIAS: AppRole[] = ["admin", "financeiro", "coordenador", "gerente", "usuario"];

const ACOES: [string, string, AppRole[], () => Promise<unknown>][] = [
  ["comprovante: cadastrar", OPERACOES, LOJA_COMPROVANTES, () => comprovantes.cadastrarComprovante({}, formulario(venda))],
  ["comprovante: anexar", OPERACOES, LOJA_COMPROVANTES, () => comprovantes.registrarAnexos(VENDA, anexo(`comprovantes/${VENDA}`))],
  ["comprovante: conferir", FINANCEIRO, QUEM_CONFERE, () => comprovantes.conferirComprovante(VENDA, {}, formulario({ acao: "conferir" }))],
  ["comprovante: conferir em lote", FINANCEIRO, QUEM_CONFERE, () => comprovantes.conferirComprovantes({}, formulario({ ids: VENDA }))],
  ["sangria: cadastrar", OPERACOES, LOJA_SANGRIAS, () => sangrias.cadastrarSangria({}, formulario(sangria))],
  ["sangria: anexar", OPERACOES, LOJA_SANGRIAS, () => sangrias.registrarComprovantes(SANGRIA, anexo(`sangrias/${SANGRIA}`))],
  ["sangria: conferir", FINANCEIRO, QUEM_CONFERE, () => sangrias.mudarSituacao(SANGRIA, {}, formulario({ acao: "conferir" }))],
  ["sangria: desfazer a conferência", FINANCEIRO, QUEM_CONFERE, () => sangrias.mudarSituacao(CONFERIDA, {}, formulario({ acao: "desfazer" }))],
  ["sangria: conferir em lote", FINANCEIRO, QUEM_CONFERE, () => sangrias.conferirSangrias({}, formulario({ ids: SANGRIA }))],
  ["sangria: enviar ao Omie", FINANCEIRO, QUEM_CONFERE, () => sangrias.enviarSangriaAoOmie(CONFERIDA, {}, new FormData())],
  ["sangria: ligar ao lançamento do Omie", FINANCEIRO, QUEM_CONFERE, () => sangrias.vincularSangriaOmie(CONFERIDA)],
  ["sangria: enviar as conferidas", FINANCEIRO, QUEM_CONFERE, () => sangrias.enviarPendentesAoOmie()],
  ["filial: cadastrar", OPERACOES, ["admin"], () => filiais.salvarFilial(null, {}, formulario({ ...loja, codigo: "T99" }))],
  ["filial: alterar", OPERACOES, ["admin"], () => filiais.salvarFilial(LOJA, {}, formulario({ ...loja, nome: "Outro nome" }))],
  ["filial: inativar", OPERACOES, ["admin"], async () => filiais.alterarStatusFilial(formulario({ id: LOJA, ativo: "false" }))],
  ["filial: empresa", OPERACOES, ["admin"], () => filiais.salvarOrganizacao(EMPRESA, {}, formulario({ razao_social: "Empresa de teste", nome_fantasia: "Outra marca" }))],
  ["filial: alvará", OPERACOES, ["admin"], () => documentos.salvarDocumentoFilial({}, formulario({ branch_id: LOJA, tipo: "alvara_sanitario", andamento: "emitido" }))],
];

let banco: ReturnType<typeof entrar>;
const gravou = () => [...banco.gravou(), ...t.omie];
/** Roda a ação como a pessoa e diz o que ela conseguiu fazer (gravar no banco ou mandar ao Omie). */
async function rodar(papel: AppRole, bloqueios: string[], acao: () => Promise<unknown>, criadaPor = EU) {
  const comuns = { branch_id: LOJA, criada_por: criadaPor, criada_em: "2026-12-01T12:00:00Z" };
  const tabelas = {
    organizations: [{ id: EMPRESA, razao_social: "Empresa de teste", nome_fantasia: "Marca", cnpj: null }],
    branches: [{ id: LOJA, ...loja, ativo: true }],
    venda_comprovantes: [{ id: VENDA, ...comuns, situacao: "ativo", conferencia: "pendente", conferencia_obs: null }],
    venda_comprovante_anexos: [{ id: "a1", comprovante_id: VENDA }],
    caixa_sangrias: [
      { id: SANGRIA, ...comuns, situacao: "pendente", omie_codigo: null, omie_situacao: null, data_deposito: hoje },
      { id: CONFERIDA, ...comuns, situacao: "conferida", omie_codigo: null, omie_situacao: null, data_deposito: hoje },
    ],
  };
  t.banco = banco = entrar({ papel, bloqueios, tabelas });
  t.omie = [];
  return await acao().catch((e: Error) => e.message);
}
const cancelarVenda = () => comprovantes.cancelarComprovante(VENDA, {}, formulario({ motivo: "Cadastrei errado" }));
const cancelarSangria = () => sangrias.mudarSituacao(SANGRIA, {}, formulario({ acao: "cancelar", nota: "Cadastrei errado" }));

describe("quem pode agir nas telas de Operações", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

  it.each(ACOES)("%s", async (_, grupo, papeis, acao) => {
    // o módulo bloqueado fecha a ação para todos, inclusive para o administrador
    for (const papel of papeis) {
      const r = await rodar(papel, [grupo], acao);
      expect(gravou(), `${papel} com ${grupo} bloqueado`).toEqual([]);
      expect(JSON.stringify(r)).toContain(SEM_PERMISSAO);
    }
    for (const papel of PAPEIS) {
      const r = await rodar(papel, [], acao);
      if (papeis.includes(papelEfetivo(papel))) expect(gravou(), `${papel} pode, e voltou ${JSON.stringify(r)}`).not.toEqual([]);
      else {
        expect(gravou(), `${papel} não pode`).toEqual([]);
        expect(JSON.stringify(r), `${papel} fica sabendo`).toContain(SEM_PERMISSAO);
      }
    }
  });

  describe("cancelar vale na loja (o que a própria pessoa cadastrou) e no financeiro (qualquer um)", () => {
    it.each<[string, string, string, () => Promise<unknown>]>([
      ["comprovante", "venda_comprovantes", VENDA, cancelarVenda],
      ["sangria", "caixa_sangrias", SANGRIA, cancelarSangria],
    ])("%s", async (_, tabela, id, cancelar) => {
      const situacao = async (papel: AppRole, bloqueios: string[], criadaPor: string) => {
        await rodar(papel, bloqueios, cancelar, criadaPor);
        return /^cancelad/.test(String(banco.linha(tabela, id)?.situacao));
      };
      // a loja cancela o que ela mesma cadastrou, e não o dos outros
      expect(await situacao("gerente", [], EU)).toBe(true);
      expect(await situacao("gerente", [], OUTRA_PESSOA)).toBe(false);
      expect(await situacao("gerente", [OPERACOES], EU)).toBe(false);
      // o financeiro cancela de qualquer pessoa, mesmo sem o módulo da loja
      expect(await situacao("financeiro", [], OUTRA_PESSOA)).toBe(true);
      expect(await situacao("financeiro", [OPERACOES], OUTRA_PESSOA)).toBe(true);
      // administrador com o Financeiro bloqueado age como a loja, como já diz a tela
      expect(await situacao("admin", [FINANCEIRO], OUTRA_PESSOA)).toBe(false);
      expect(await situacao("admin", [FINANCEIRO], EU)).toBe(true);
      expect(await situacao("admin", [FINANCEIRO, OPERACOES], EU)).toBe(false);
      expect(await situacao("rh", [], EU)).toBe(false);
    });
  });
});
