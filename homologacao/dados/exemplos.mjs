// Alguns registros de cada módulo, para toda tela de detalhe ter o que abrir. Volume e casos especiais ficam nos testes de cada módulo.
export async function semear(db, ctx) {
  const { F001, F002, F301 } = ctx.filiais;
  const { admin, gerente, lider, ti, rh, financeiro, usuario } = ctx.usuarios;
  const [ontem, semana, mes] = [ctx.dia(-1), ctx.dia(-7), ctx.mes(0)];
  const hora = (dia, h = "10:00") => `${dia}T${h}:00-03:00`;
  const doisModulos = async (tabela, linhas) => { for (const p of ["", "gi_"]) await ctx.inserir(`${p}${tabela}`, linhas(p)); };

  /** Em várias tabelas o banco carimba quem gravou (auth.uid()): daqui em diante, grava como esta pessoa. */
  const quem = (u) => db.query("select set_config('request.jwt.claims', $1, true)", [u ? JSON.stringify({ sub: u.id, role: "authenticated" }) : ""]);

  // chamados
  await ctx.inserir("tickets", [
    { titulo: "Computador do caixa não liga", categoria: "ti", subcategoria: "informatica", branch_id: F001.id, solicitante: gerente.id, status: "aberto", responsavel: null, resolved_at: null, created_at: hora(ontem) },
    { titulo: "Internet fora do ar", categoria: "ti", subcategoria: "informatica", branch_id: F002.id, solicitante: lider.id, status: "em_atendimento", responsavel: ti.id, resolved_at: null, created_at: hora(semana) },
    { titulo: "Lâmpada queimada na fachada", categoria: "manutencao", subcategoria: "manutencao_fachada", branch_id: F001.id, solicitante: gerente.id, status: "aguardando_terceiro", responsavel: null, resolved_at: null, created_at: hora(ctx.dia(-3)) },
    { titulo: "Dúvida sobre férias", categoria: "rh", subcategoria: "ferias", branch_id: F301.id, solicitante: usuario.id, status: "resolvido", responsavel: rh.id, resolved_at: hora(ontem), created_at: hora(semana) },
  ].map((t, i) => ({ id: ctx.id(`chamado:${i}`), prioridade: ["critica", "alta", "normal", "baixa"][i], descricao: "Chamado de teste.", ...t })));
  await ctx.inserir("ticket_comments", [{ ticket_id: ctx.id("chamado:1"), author_id: ti.id, comentario: "Já estou vendo." }]);
  await ctx.inserir("ticket_history", [{ ticket_id: ctx.id("chamado:1"), author_id: ti.id, acao: "status", de: "aberto", para: "em_atendimento" }]);

  // TI
  await ctx.inserir("it_assets", [
    { id: ctx.id("ativo:1"), branch_id: F001.id, tipo: "computador", descricao: "Desktop do caixa 1", patrimonio: "TI-F001-PC-001", responsavel_employee_id: ctx.funcionarios[2].id, garantia_ate: ctx.dia(20) },
    { id: ctx.id("ativo:2"), branch_id: F002.id, tipo: "impressora", descricao: "Impressora de cupom", patrimonio: "TI-F002-IM-001", responsavel_employee_id: null, garantia_ate: null },
  ]);

  // RH
  await ctx.inserir("employee_aso", ctx.funcionarios.slice(0, 4).map((f, i) => ({ employee_id: f.id, tipo: "periodico", data_realizacao: ctx.dia(-360), data_validade: [ctx.dia(-5), ctx.dia(15), ctx.dia(200), null][i] })));
  await ctx.inserir("employee_salaries", ctx.funcionarios.slice(0, 12).map((f, i) => ({ employee_id: f.id, salario: 2000 + i * 100, vigencia_inicio: f.data_admissao, origem: "Cadastro" })));
  await ctx.inserir("payroll_records", ctx.funcionarios.slice(0, 12).map((f, i) => ({ id: ctx.id(`folha:${i}`), employee_id: f.id, competencia: ctx.mes(-1).slice(0, 7), salario_base: 2000 + i * 100 })));
  await ctx.inserir("rh_contratacoes", [{ id: ctx.id("contratacao:1"), token: "link-de-teste-da-homologacao", nome_previsto: "Pessoa Nova de Teste", branch_id: F001.id, criado_por: rh.id, expira_em: hora(ctx.dia(7)), status: "aberta" }]);
  await ctx.inserir("denuncias", [{ id: ctx.id("denuncia:1"), protocolo: "TESTE-0001", chave_hash: "0".repeat(64), categoria: "conduta", descricao: "Relato inventado, só para a tela de teste ter o que mostrar." }]);

  // ponto
  await ctx.inserir("ponto_jornadas", [{ id: ctx.id("jornada:1"), nome: "Comercial de teste", tipo: "semanal" }]);
  await ctx.inserir("ponto_jornada_dias", [1, 2, 3, 4, 5].map((posicao) => ({ jornada_id: ctx.id("jornada:1"), posicao, folga: false, entrada: "08:00", intervalo_inicio: "12:00", intervalo_fim: "13:00", saida: "17:00" })));
  await ctx.inserir("ponto_vinculos", ctx.funcionarios.filter((f) => f.filial === "F001").map((f) => ({ employee_id: f.id, jornada_id: ctx.id("jornada:1"), inicio: ctx.mes(-1) })));
  await ctx.inserir("relogio_links", [{ branch_id: F001.id, token_hash: "1".repeat(64) }]);

  // financeiro
  // a conta do Omie não vem das migrações (na produção foi preenchida na tela): um número inventado libera a primeira carteira
  const conta = (await db.query("update public.fin_contas_bancarias set aceita_sangria = true, omie_varela = 900001 where id = (select id from public.fin_contas_bancarias where ativa order by apelido limit 1) returning id, apelido")).rows[0];
  await ctx.inserir("fin_categorias", [
    { id: ctx.id("categoria:receita"), tipo: "receber", grupo: "Vendas", nome: "Vendas de teste" },
    { id: ctx.id("categoria:despesa"), tipo: "pagar", grupo: "Despesas gerais", nome: "Aluguel de teste" },
  ]);
  await ctx.inserir("fin_lancamentos", [F001, F002, F301].flatMap((f, i) => ["receita", "despesa"].map((c) => ({ id: ctx.id(`lancamento:${i}:${c}`), branch_id: f.id, tipo: c === "receita" ? "receber" : "pagar", categoria_id: ctx.id(`categoria:${c}`), valor: c === "receita" ? 10000 + i : 3000 + i, data: mes, competencia: mes.slice(0, 7) }))));
  await ctx.inserir("caixa_diferencas", [{ id: ctx.id("diferenca:1"), branch_id: F001.id, dia: ontem, nome_operador: "Operador de teste", informado: 100, diferenca: -35.5 }]);
  await quem(gerente);
  await ctx.inserir("caixa_sangrias", [
    { id: ctx.id("sangria:1"), branch_id: F001.id, conta_id: conta.id, conta_apelido: conta.apelido, data_retirada: semana, data_deposito: ontem, valor: 1500 },
  ]);
  await ctx.inserir("venda_comprovantes", [
    { id: ctx.id("comprovante:1"), branch_id: F001.id, tipo: "crediario", empresa: null, cliente: "Cliente de teste", valor: 250.9, data_compra: ontem },
    { id: ctx.id("comprovante:2"), branch_id: F002.id, tipo: "convenio", empresa: "Empresa conveniada de teste", cliente: "Cliente de teste", valor: 80, data_compra: ontem },
  ]);
  await quem(null);

  // conciliação da FCT e da GI: mesma conta em duas rodadas, uma com o banco diferente do costume
  const barra = (banco, n) => banco + String(n).padStart(41, "0");
  await doisModulos("conc_conciliacoes", (p) => [1, 2].map((n) => ({ id: ctx.id(`${p}conciliacao:${n}`), fil_min: 1, fil_max: 504, criado_em: hora(ctx.dia(n - 3)), criado_por: financeiro.id })));
  await doisModulos("conc_itens", (p) =>
    [1, 2].flatMap((n) =>
      Array.from({ length: 12 }, (_, i) => ({
        conciliacao_id: ctx.id(`${p}conciliacao:${n}`), chave: i < 9 ? `DDA${i}|${[1, 2, 301][i % 3]}` : `TRIER${i}|1`, grupo: ["exato", "so_dda", "aproximado"][i % 3], categoria: i % 3 === 1 ? "SO_DDA" : "OK",
        beneficiario: `FORNECEDOR DE TESTE ${i % 3}`, fornecedor: `FORNECEDOR DE TESTE ${i % 3}`, cnpj: `1000000${i % 3}000101`, barra: i < 9 ? barra(i === 8 ? "237" : "341", i) : null, valor: 100 + i * 10.5, vencimento: ctx.dia(i + 2),
        dados: i === 8 ? { anomalias: ["banco diferente do habitual (antes: 341; agora: 237)"] } : {},
      })),
    ));
  await doisModulos("conc_pendencias", () => [{ chave: "DDA1|2", problema: "SO_DDA", beneficiario: "FORNECEDOR DE TESTE 1", valor: 110.5, vencimento: ctx.dia(3), status: "pendente" }]);
  await doisModulos("conc_regras", (p) => [{ id: ctx.id(`${p}regra:1`), nome: "Regra de teste", nome_contem: "FORNECEDOR DE TESTE", categoria_omie: "Compras de teste" }]);
  await ctx.inserir("gi_conc_depara", [{ dda: "FORNECEDOR DE TESTE 1", fornecedores: ["FORNECEDOR CERTO DE TESTE"] }]);

  // operações
  await quem(admin);
  await ctx.inserir("coord_checklists", [{ id: ctx.id("visita:1"), branch_id: F001.id, data: ontem, gerente_id: gerente.id, notas: [{ item: "Organização da loja", nota: 4 }] }]);
  await ctx.inserir("aud_checklists", [{ id: ctx.id("auditoria:1"), branch_id: F001.id, aberto_em: hora(ontem), respostas: [{ pergunta: "Loja limpa", itens: [{ item: "Piso", resposta: "sim" }] }] }]);
  await ctx.inserir("aud_estoques", [{ id: ctx.id("estoque:1"), codigo: "TESTE2", branch_id: F001.id, criado_por: admin.id }]);
  await ctx.inserir("aud_precificacoes", [{ id: ctx.id("precificacao:1"), branch_id: F001.id }]);
  await quem(null);

  // comercial e compras
  await ctx.inserir("mkt_lojas", [{ branch_id: F001.id, lat: -28.67, lng: -49.37 }]);
  await ctx.inserir("mkt_empresas", [{ id: ctx.id("empresa-mkt:1"), branch_id: F001.id, nome: "Empresa vizinha de teste" }]);
  await ctx.inserir("cmp_agenda", [{ id: ctx.id("agenda:1"), nome: "Fornecedor de teste", fabricantes: ["LABORATORIO TESTE"], dias_semana: [1, 4] }]);
  await ctx.inserir("cmp_pedidos", [{ id: ctx.id("pedido:1"), numero: 1001, filial_codigo: "1", data_pedido: semana, laboratorio: "LABORATORIO TESTE" }]);
  await ctx.inserir("cmp_notas", [{ id: ctx.id("nota:1"), filial_codigo: "1", fornecedor_codigo: "10", fornecedor_nome: "Fornecedor de teste", numero: "555", serie: "1", data_emissao: ontem, data_entrada: ontem }]);
}
