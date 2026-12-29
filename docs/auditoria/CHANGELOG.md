# Mudanças

## 29/12/2026: conciliação automática por empresa

- A rodada não cabia nos 5 minutos do servidor e parava no meio. Agora cada empresa é conciliada na sua vez, o que foi feito fica guardado e o resto continua sozinho antes do envio ao Omie. O botão "Rodar agora" também segue até a última empresa.

## 23/12/2026: segunda auditoria

- **No ar (PRs 35 a 42):** Saúde das integrações, avisos que abrem a lista certa, motivos do fechamento do ponto, Digitado × Trier na DRE, data dos dados nas telas, portal mais rápido, central de recursos, página inicial por cargo, favoritos, filial 360° e visual novo.
- Conferência dos dados, que compara os números entre os módulos todo dia e avisa sem corrigir nada.

## 23/12/2026: primeira entrega da auditoria (PR 32)

### Dinheiro
- "2.500" vale dois mil e quinhentos em todas as telas, e o valor que será gravado aparece embaixo do campo.
- Fluxo de caixa, DRE, vendas do dia e troca de salário são gravados inteiros ou não são gravados.
- Reimportar um mês antigo da DRE não apaga mais as filiais que ficaram de fora.
- As retiradas e as sangrias somam o período inteiro, não só as primeiras 1.000 linhas.

### DDA × Trier
- Aviso de banco, CNPJ ou fornecedor novo fica até alguém conferir e liberar, e segura o envio à Omie, inclusive o automático.
- Conta já enviada não volta a pendente.
- A consulta de Fornecedores e a da busca levam menos de meio segundo.

### Pendências, Chamados, RH e Filiais
- Setor só aparece em dia quando tudo foi verificado; consulta que falha é dita como falha.
- Cartão e lista de Chamados contam pelo mesmo critério. O chamado pode ser ligado ao equipamento.
- ASO conta pessoa, em cinco situações, cada uma com a sua lista.
- Formulário com erro não apaga o que foi digitado. Documentos da contratação vão direto para o armazenamento.
- Conciliação vencida deixou de pintar a filial como crítica.

### Ponto
- Uma marcação por vez, turno da noite na sequência certa, mês fechado protegido e espelho guardado no fechamento.
- Matrícula repetida na mesma filial: o relógio pergunta quem é.

### Acesso
- Conta criada fora do convite nasce desativada, e conta desativada perde o acesso na hora.
- Quem é desativado com o portal aberto lê o aviso na tela de login, em vez de um erro do navegador.
- CPF, RG, endereço e outros dados pessoais só para administrador e RH. Dados de rede dos equipamentos só para administrador e TI.
- A trilha de auditoria guarda o nome de quem fez, mesmo depois de a conta ser excluída.

### Robôs
- Cada rodada fica registrada com o resultado: feito, em parte, erro ou nada a fazer.
- O histórico do CRM não fica mais preso no mesmo dia.

### Administração
- Tela Recursos, com cinco chaves desligadas para o que depende de decisão da empresa.

### Base
- 27 migrações (0231 a 0373), mais a 0132, que estava no repositório e nunca tinha sido aplicada: sem ela, os arquivos recusados pelo agente do banco não apareciam em Robôs.
- Mais de 1.500 testes automáticos, homologação local com dados fictícios e ESLint zerado.
- A 0374 só registra no repositório a versão de uma função que já roda em produção.

## 22/12/2026: Compras, pedidos × notas (PR 27)

- A tela voltou a abrir: o cruzamento somava as notas de novo para cada item e passava do limite de tempo do banco.
