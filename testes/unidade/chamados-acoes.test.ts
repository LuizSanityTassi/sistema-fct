import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

// a sessão é a de verdade: o que muda de um teste para o outro é o cadastro da pessoa
const estado = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => estado.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));

import { abrirChamado, alterarPrioridade, alterarStatusChamado, assumirChamado, atribuirChamado, comentarChamado } from "@/app/(app)/chamados/actions";
import { adicionarGasto, aprovarGasto, aprovarGastosEmLote, editarGasto, removerGasto } from "@/app/(app)/chamados/gastos-actions";
import { gerarChaveAgenteWpp, salvarDestinosWpp, testarGrupoWpp } from "@/app/(app)/chamados/whatsapp/actions";
import { solicitarAcesso } from "@/app/(app)/ti/acessos/actions";
import { SEM_PERMISSAO } from "@/lib/auth/session";

const EU = "00000000-0000-4000-8000-000000000001";
const ANA = "00000000-0000-4000-8000-000000000002";
const LOJA = "00000000-0000-4000-8000-00000000000a";
const CHAMADO = "00000000-0000-4000-8000-0000000000c1";
const GASTO = "00000000-0000-4000-8000-0000000000d1";
const PEDIDO = "00000000-0000-4000-8000-0000000000e1";

const pessoa = (p: Linha = {}): Linha => ({ id: EU, nome: "Pessoa de teste", papel: "admin", branch_id: LOJA, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: [], ...p });

function entrar(eu: Linha = {}, o: Opcoes = {}) {
  const falso = supabaseFalso({
    ...o,
    unicos: { tickets: [["id"]], ...o.unicos },
    // quem atende é o banco que diz (migração 0224): aqui, só a Ana
    rpc: { chamados_atendentes: () => [{ id: ANA, nome: "Ana", papel: "ti" }], ...o.rpc },
    tabelas: {
      profiles: [pessoa(eu), pessoa({ id: ANA, nome: "Ana", papel: "ti" })],
      branches: [{ id: LOJA, codigo: "F001", nome: "Centro" }],
      tickets: [{ id: CHAMADO, numero: 7, titulo: "Balança com defeito", descricao: null, categoria: "manutencao", subcategoria: "manutencoes", prioridade: "normal", status: "aberto", solicitante: ANA, responsavel: null, branch_id: LOJA }],
      ticket_gastos: [{ id: GASTO, ticket_id: CHAMADO, secao: "terceirizado", valor: 100, descricao: null, data_gasto: "2026-12-01", aprovado_em: null }],
      wpp_grupos: [{ jid: "1@g.us", nome: "Grupo da TI" }],
      wpp_destinos: [{ categoria: "ti", grupo_jid: "1@g.us", grupo_nome: "Grupo da TI", ativo: true }],
      ...o.tabelas,
    },
  });
  estado.banco = { ...falso, auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => ({}) } };
  return falso;
}
const campos = (c: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(c)) fd.set(k, v);
  return fd;
};
/** O que a ação respondeu, ou para onde ela levou. */
const rodar = async (acao: () => Promise<unknown>) => {
  try {
    return (await acao()) as { erro?: string; erros?: Record<string, string>; ok?: string } | undefined;
  } catch (e) {
    return { foi: (e as Error).message.replace("REDIRECT ", "") };
  }
};
const ABERTURA = { titulo: "Impressora parada", descricao: "Não liga", tipo: "informatica", branch_id: LOJA, pedido: PEDIDO };
const GASTO_NOVO = { secao: "terceirizado", valor: "150,00", data_gasto: "2026-12-10" };
const VISTO = { id: GASTO, ticket_id: CHAMADO, valor: "100", secao: "terceirizado", data_gasto: "2026-12-01", desfazer: "0" };

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("módulo bloqueado e papel errado não gravam", () => {
  const acoes: Record<string, () => Promise<unknown>> = {
    "abrir chamado": () => abrirChamado({}, campos(ABERTURA)),
    comentar: () => comentarChamado(CHAMADO, {}, campos({ comentario: "Oi" })),
    assumir: () => assumirChamado(CHAMADO, null, {}, campos({})),
    atribuir: () => atribuirChamado(CHAMADO, {}, campos({ responsavel: ANA })),
    "mudar a situação": () => alterarStatusChamado(CHAMADO, {}, campos({ status: "em_analise" })),
    "mudar a prioridade": () => alterarPrioridade(CHAMADO, {}, campos({ prioridade: "alta" })),
    "lançar gasto": () => adicionarGasto(CHAMADO, {}, campos(GASTO_NOVO)),
    "trocar a chave do WhatsApp": () => gerarChaveAgenteWpp(),
    "ligar os grupos do WhatsApp": () => salvarDestinosWpp({}, campos({ grupo_ti: "1@g.us", ativo_ti: "on" })),
    "testar o grupo do WhatsApp": () => testarGrupoWpp(campos({ categoria: "ti" })),
  };

  it.each(Object.keys(acoes))("%s: quem teve Operações bloqueado não grava, nem o administrador", async (nome) => {
    const banco = entrar({ equipe_manutencao: true, modulos_bloqueados: ["Operações"] });
    expect(await rodar(acoes[nome])).toMatchObject({ erro: SEM_PERMISSAO });
    expect(banco.gravacoes).toEqual([]);
  });

  it.each(Object.keys(acoes))("%s: sem o bloqueio, continua gravando", async (nome) => {
    const banco = entrar();
    expect(await rodar(acoes[nome])).not.toMatchObject({ erro: expect.anything() });
    expect(banco.gravacoes.length).toBeGreaterThan(0);
  });

  const comGasto: Record<string, () => Promise<unknown>> = {
    editar: () => editarGasto(GASTO, {}, campos(GASTO_NOVO)),
    excluir: () => removerGasto(campos({ id: GASTO, ticket_id: CHAMADO })),
    aprovar: () => aprovarGasto({}, campos(VISTO)),
    "aprovar marcados": () => aprovarGastosEmLote({}, campos({ gasto: JSON.stringify(VISTO) })),
  };

  it.each(Object.keys(comGasto))("%s gasto: vale para quem abre a ficha do chamado ou a lista de gastos", async (qual) => {
    const agir = comGasto[qual];
    const eu = { papel: "manutencao", equipe_manutencao: true };
    // o papel Manutenção não leva a marcação da equipe: aprovar e excluir pedem a marcação em outro cargo
    const quem = qual === "editar" ? eu : { ...eu, papel: "compras" };
    for (const bloqueio of [["Operações"], ["Manutenção"]]) {
      const banco = entrar({ ...quem, modulos_bloqueados: bloqueio });
      expect(await rodar(agir), bloqueio[0]).toMatchObject({ ok: expect.any(String) });
      expect(banco.gravacoes[0].tabela).toBe("ticket_gastos");
    }
    const banco = entrar({ ...quem, modulos_bloqueados: ["Operações", "Manutenção"] });
    expect(await rodar(agir)).toMatchObject({ erro: SEM_PERMISSAO });
    expect(banco.gravacoes).toEqual([]);
  });

  it("pedir acesso a um sistema: módulo TI bloqueado não grava", async () => {
    const pedido = campos({ tipo: "novo", sistema: "Outro", pessoa: "Fulana de Tal", justificativa: "Trocou de setor" });
    const banco = entrar({ papel: "gerente", modulos_bloqueados: ["TI"] });
    expect(await rodar(() => solicitarAcesso({}, pedido))).toMatchObject({ erro: SEM_PERMISSAO });
    expect(banco.gravacoes).toEqual([]);
    entrar({ papel: "gerente" });
    expect(await rodar(() => solicitarAcesso({}, pedido))).toMatchObject({ foi: expect.stringMatching(/^\/chamados\/.+aberto=1$/) });
  });

  it("os papéis continuam os mesmos: WhatsApp só do administrador, aprovar e excluir só da equipe de manutenção", async () => {
    for (const papel of ["ti", "rh", "gerente", "manutencao"]) {
      const banco = entrar({ papel });
      for (const nome of ["trocar a chave do WhatsApp", "ligar os grupos do WhatsApp", "testar o grupo do WhatsApp"]) expect(await rodar(acoes[nome]), `${papel}: ${nome}`).toMatchObject({ erro: expect.any(String) });
      for (const nome of ["excluir", "aprovar", "aprovar marcados"]) expect(await rodar(comGasto[nome]), `${papel}: ${nome}`).toMatchObject({ erro: expect.any(String) });
      expect(banco.gravacoes).toEqual([]);
    }
  });
});

describe("abrir chamado", () => {
  const abertos = (b: ReturnType<typeof entrar>) => b.gravacoes.filter((g) => g.tabela === "tickets");

  it("reenviar o mesmo formulário leva ao chamado que já foi aberto", async () => {
    const banco = entrar({ papel: "gerente" });
    const destino = await rodar(() => abrirChamado({}, campos(ABERTURA)));
    expect(destino).toEqual({ foi: `/chamados/${PEDIDO}?aberto=1` });
    expect(await rodar(() => abrirChamado({}, campos(ABERTURA)))).toEqual(destino);
    expect(abertos(banco)).toHaveLength(1);
    expect(banco.gravacoes.filter((g) => g.tabela === "ticket_history")).toHaveLength(1);
  });

  it("sem conseguir conferir o reenvio, não abre outro e diz onde olhar", async () => {
    const banco = entrar({ papel: "gerente" }, { falhar: (c) => (c.tabela === "tickets" && c.operacao === "ler" ? "timeout" : undefined) });
    await rodar(() => abrirChamado({}, campos(ABERTURA)));
    expect(await rodar(() => abrirChamado({}, campos(ABERTURA)))).toMatchObject({ erro: expect.stringContaining("Veja na lista de chamados") });
    expect(abertos(banco)).toHaveLength(1);
  });

  it("código de um chamado de outra pessoa não leva a ele", async () => {
    const banco = entrar({ papel: "gerente" });
    const destino = await rodar(() => abrirChamado({}, campos({ ...ABERTURA, pedido: CHAMADO, titulo: "Balança com defeito", tipo: "manutencoes", descricao: "" })));
    expect(destino).not.toMatchObject({ foi: expect.stringContaining(CHAMADO) });
    expect(abertos(banco)).toHaveLength(1);
  });

  it("voltar ao formulário e escrever outro problema abre outro chamado", async () => {
    const banco = entrar({ papel: "gerente" });
    await rodar(() => abrirChamado({}, campos(ABERTURA)));
    const segundo = await rodar(() => abrirChamado({}, campos({ ...ABERTURA, titulo: "Internet caiu" })));
    expect(segundo).toMatchObject({ foi: expect.stringMatching(/^\/chamados\/.+aberto=1$/) });
    expect(segundo).not.toMatchObject({ foi: `/chamados/${PEDIDO}?aberto=1` });
    expect(abertos(banco)).toHaveLength(2);
  });

  it("banco que ainda não aceita o código da tela (antes da migração 0290): o chamado abre do mesmo jeito", async () => {
    const recusa = { message: "permission denied for table tickets", code: "42501" };
    let tentativas = 0;
    const banco = entrar({ papel: "gerente" }, { falhar: (c) => (c.tabela === "tickets" && c.operacao === "inserir" && ++tentativas === 1 ? recusa : undefined) });
    expect(await rodar(() => abrirChamado({}, campos(ABERTURA)))).toMatchObject({ foi: expect.stringMatching(/^\/chamados\/.+aberto=1$/) });
    expect(abertos(banco)).toHaveLength(1);
    expect(abertos(banco)[0].valores[0]).not.toHaveProperty("id", PEDIDO);
    // sem permissão de verdade: tenta uma vez sem o código e desiste
    const outro = entrar({ papel: "gerente" }, { falhar: (c) => (c.tabela === "tickets" && c.operacao === "inserir" ? recusa : undefined) });
    expect(await rodar(() => abrirChamado({}, campos(ABERTURA)))).toMatchObject({ erro: expect.stringContaining("Não foi possível abrir o chamado") });
    expect(outro.gravacoes).toEqual([]);
  });

  it("falha do banco explica o que fazer, sem texto técnico", async () => {
    const banco = entrar({}, { falhar: (c) => (c.tabela === "tickets" && c.operacao === "inserir" ? "canceling statement due to statement timeout" : undefined) });
    const r = await rodar(() => abrirChamado({}, campos(ABERTURA)));
    expect(r).toMatchObject({ erro: expect.stringContaining("Não foi possível abrir o chamado") });
    expect(JSON.stringify(r)).not.toContain("statement");
    expect(banco.gravacoes).toEqual([]);
  });
});

describe("anexo do chamado", () => {
  const foto = (nome = "foto da geladeira.jpg", type = "image/jpeg", mb = 1) => new File([new Uint8Array(mb * 1024 * 1024)], nome, { type });
  const com = (c: Record<string, string>, ...arquivos: File[]) => {
    const fd = campos(c);
    for (const a of arquivos) fd.append("arquivo", a);
    return fd;
  };
  const naPasta = (b: ReturnType<typeof entrar>, id: string) => Object.keys(b.arquivos).filter((a) => a.startsWith(`documentos/chamados/${id}/`));
  const foraDoAr: Opcoes = { falharArquivo: (op) => (op === "upload" ? "bucket fora do ar" : undefined) };

  it("as fotos entram no chamado, e reenviar o mesmo formulário não repete nenhuma", async () => {
    const banco = entrar();
    for (let vez = 0; vez < 2; vez++) expect(await rodar(() => abrirChamado({}, com(ABERTURA, foto(), foto("etiqueta.png", "image/png"))))).toEqual({ foi: `/chamados/${PEDIDO}?aberto=1` });
    expect(naPasta(banco, PEDIDO)).toHaveLength(2);
    expect(banco.gravacoes.filter((g) => g.tabela === "ticket_attachments").map((g) => g.valores[0])).toMatchObject([{ ticket_id: PEDIDO, nome: "foto da geladeira.jpg", uploaded_by: EU }, { nome: "etiqueta.png" }]);
  });

  it("se da primeira vez a foto não foi, o reenvio manda", async () => {
    const banco = entrar({}, { falharArquivo: (op) => (op === "upload" && primeira ? "bucket fora do ar" : undefined) });
    let primeira = true;
    expect(await rodar(() => abrirChamado({}, com(ABERTURA, foto())))).toEqual({ foi: `/chamados/${PEDIDO}?aberto=1&faltou=1` });
    primeira = false;
    expect(await rodar(() => abrirChamado({}, com(ABERTURA, foto())))).toEqual({ foi: `/chamados/${PEDIDO}?aberto=1` });
    expect(naPasta(banco, PEDIDO)).toHaveLength(1);
  });

  it("formato que não vale e envio grande demais são recusados antes de abrir o chamado", async () => {
    const banco = entrar();
    expect(await rodar(() => abrirChamado({}, com(ABERTURA, foto("fotos.zip", "application/zip"))))).toMatchObject({ erros: { arquivo: expect.stringContaining("Formato não aceito") } });
    expect(await rodar(() => abrirChamado({}, com(ABERTURA, foto("laudo.pdf", "application/pdf", 5))))).toMatchObject({ erros: { arquivo: expect.stringContaining("4 MB") } });
    expect(banco.gravacoes).toEqual([]);
  });

  it("no comentário, a foto que falhou não deixa o texto gravado pela metade", async () => {
    const banco = entrar({}, foraDoAr);
    expect(await rodar(() => comentarChamado(CHAMADO, {}, com({ comentario: "Segue a foto" }, foto())))).toMatchObject({ erro: expect.stringContaining("anexo") });
    expect(banco.gravacoes).toEqual([]);
    const certo = entrar();
    expect(await rodar(() => comentarChamado(CHAMADO, {}, com({ comentario: "Segue a foto" }, foto())))).toMatchObject({ ok: expect.any(String) });
    expect(certo.gravacoes.map((g) => g.tabela).slice(0, 2)).toEqual(["ticket_attachments", "ticket_comments"]);
  });
});

describe("a ação que não deu certo diz por quê", () => {
  it("assumir: falha do banco e chamado que a pessoa não pode mexer", async () => {
    const assumir = (visto: string | null = null) => rodar(() => assumirChamado(CHAMADO, visto, {}, campos({})));
    entrar({}, { falhar: (c) => (c.tabela === "tickets" && c.operacao === "alterar" ? "timeout" : undefined) });
    expect(await assumir()).toMatchObject({ erro: expect.stringContaining("Não foi possível assumir") });
    entrar({}, { falhar: (c) => (c.tabela === "tickets" && c.operacao === "ler" ? "timeout" : undefined) });
    expect(await assumir()).toEqual({ erro: "Não consegui abrir o chamado agora. Tente de novo." });
    const banco = entrar({}, { escondida: () => true });
    expect(await assumir()).toMatchObject({ erro: expect.any(String) });
    expect(banco.gravacoes.filter((g) => g.linhas > 0)).toEqual([]);
    // a página mostrava outra pessoa como responsável
    expect(await assumir(ANA)).toMatchObject({ erro: expect.stringContaining("mudou") });
    entrar({ papel: "gerente" });
    expect(await assumir()).toMatchObject({ erro: "Você não atende esta categoria." });
  });

  it("assumir com sucesso grava o responsável e a triagem", async () => {
    const banco = entrar();
    expect(await rodar(() => assumirChamado(CHAMADO, null, {}, campos({})))).toMatchObject({ ok: expect.any(String) });
    expect(banco.gravacoes[0]).toMatchObject({ tabela: "tickets", valores: [{ responsavel: EU, status: "em_analise" }], linhas: 1 });
  });

  it("mudar a situação: diz o que valeu e o que não valeu", async () => {
    const mudar = () => rodar(() => alterarStatusChamado(CHAMADO, {}, campos({ status: "em_analise", comentario: "Vou ver hoje" })));
    const banco = entrar({}, { falhar: (c) => (c.tabela === "ticket_comments" ? "timeout" : undefined) });
    expect(await mudar()).toMatchObject({ erro: expect.stringContaining("mas o comentário não foi gravado") });
    expect(banco.gravacoes[0]).toMatchObject({ tabela: "tickets", linhas: 1 });

    const outro = entrar({}, { falhar: (c) => (c.tabela === "tickets" && c.operacao === "alterar" ? "timeout" : undefined) });
    expect(await mudar()).toMatchObject({ erro: expect.stringContaining("Não foi possível alterar") });
    expect(outro.gravacoes).toEqual([]);

    const certo = entrar();
    expect(await mudar()).toMatchObject({ ok: "Chamado triagem." });
    expect(certo.gravacoes.map((g) => g.tabela).slice(0, 4)).toEqual(["tickets", "ticket_comments", "ticket_history", "audit_logs"]);
  });

  it("aprovar e excluir gasto: falha do banco e gasto que mudou desde que a tela abriu", async () => {
    const equipe = { papel: "compras", equipe_manutencao: true };
    entrar(equipe, { falhar: (c) => (c.tabela === "ticket_gastos" ? "timeout" : undefined) });
    expect(await rodar(() => aprovarGasto({}, campos(VISTO)))).toMatchObject({ erro: expect.stringContaining("Não foi possível aprovar") });
    expect(await rodar(() => removerGasto(campos({ id: GASTO, ticket_id: CHAMADO })))).toMatchObject({ erro: expect.stringContaining("Não foi possível excluir") });
    const banco = entrar(equipe);
    expect(await rodar(() => aprovarGasto({}, campos({ ...VISTO, valor: "90" })))).toMatchObject({ erro: expect.stringContaining("mudou") });
    expect(await rodar(() => removerGasto(campos({ id: PEDIDO, ticket_id: CHAMADO })))).toMatchObject({ erro: expect.any(String) });
    expect(banco.gravacoes.filter((g) => g.linhas > 0)).toEqual([]);
  });

  it("testar o grupo: sem grupo ligado e com falha do banco", async () => {
    entrar();
    expect(await rodar(() => testarGrupoWpp(campos({ categoria: "rh" })))).toMatchObject({ erro: expect.stringContaining("grupo") });
    entrar({}, { falhar: (c) => (c.tabela === "wpp_fila" ? "timeout" : undefined) });
    expect(await rodar(() => testarGrupoWpp(campos({ categoria: "ti" })))).toMatchObject({ erro: expect.stringContaining("Não foi possível") });
    entrar();
    expect(await rodar(() => testarGrupoWpp(campos({ categoria: "ti" })))).toMatchObject({ ok: expect.stringContaining("fila") });
  });

  it("salvar os grupos sem conseguir ler a lista não desliga nenhum setor", async () => {
    const banco = entrar({}, { falhar: (c) => (c.tabela === "wpp_grupos" ? "timeout" : undefined) });
    expect(await rodar(() => salvarDestinosWpp({}, campos({ grupo_ti: "1@g.us", ativo_ti: "on" })))).toMatchObject({ erro: expect.stringContaining("nada foi alterado") });
    expect(banco.gravacoes).toEqual([]);
  });
});

describe("atribuir chamado", () => {
  const atribuir = () => rodar(() => atribuirChamado(CHAMADO, {}, campos({ responsavel: ANA })));

  it("só aceita quem o banco diz que atende o setor", async () => {
    const banco = entrar({}, { rpc: { chamados_atendentes: () => [] } });
    expect(await atribuir()).toMatchObject({ erro: expect.stringContaining("não atende") });
    expect(banco.gravacoes).toEqual([]);
    const certo = entrar();
    expect(await atribuir()).toMatchObject({ ok: "Atribuído a Ana." });
    expect(certo.gravacoes[0]).toMatchObject({ tabela: "tickets", valores: [{ responsavel: ANA }] });
  });

  it("sem conseguir conferir a pessoa, não atribui nem diz que ela não atende", async () => {
    const banco = entrar({}, { falhar: (c) => (c.tabela === "rpc:chamados_atendentes" ? "timeout" : undefined) });
    expect(await atribuir()).toMatchObject({ erro: expect.stringContaining("Não consegui conferir") });
    expect(banco.gravacoes).toEqual([]);
  });
});
