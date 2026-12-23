# Pendências

## Decisões da empresa

144 pontos esperam uma resposta. Até lá, o sistema continua como estava. As perguntas estão na aba Decisões da planilha do responsável, com um espaço para a resposta.

| Módulo | Perguntas |
|---|---:|
| 01 Diretoria Estratégica | 4 |
| 03 Recursos Humanos | 16 |
| 04 Ponto Eletrônico | 14 |
| 05 Operações | 20 |
| 06 Coordenação Regional | 4 |
| 07 Auditoria de Lojas | 6 |
| 08 Comercial | 10 |
| 09 Compras | 4 |
| 10 Manutenção | 3 |
| 11 Tecnologia da Informação | 4 |
| 12 Financeiro | 36 |
| 13 DDA × Trier | 8 |
| 14 Automações | 4 |
| 15 Administração | 7 |
| Casca (login, menu, início, busca) | 1 |
| Banco de dados | 3 |

## Recursos prontos e desligados

Ligam em Administração → Recursos, sem publicar de novo.

| Recurso | O que decidir antes |
|---|---|
| Aprovar computador novo no leitor de digital | quem atende a loja quando um computador é trocado |
| Espelho de mês fechado fica como estava | se a folha já assinada deve ficar congelada |
| Retiradas de caixa: com um banco escolhido, só os depósitos | se alguém confere as lojas com um banco escolhido |
| DRE: o que foi digitado vale mais que o Trier | qual número vale quando os dois existem. **Não ligar ainda:** o total mostrado na auditoria precisa de um ajuste antes |
| Só quem enviou o anexo pode apagar | se um colega da loja pode tirar o comprovante de outro |

## Dependências externas

- Agente do WhatsApp: ainda não foi ligado; falta gerar a chave em Chamados → WhatsApp dos setores. Quando for, usar a pasta `scripts/agente-whatsapp` desta versão (passos no `LEIA-ME.txt`).
- Agente do retorno do banco, Trier, Omie, Bunker e Click: o portal depende de cada um estar no ar e com a senha válida.
- Os arquivos de auditoria citados no pedido original não chegaram; a leitura foi feita direto no código.

## Falta validar no uso real

- Primeira conciliação e primeiro envio à Omie com as regras novas de aviso.
- Fechamento do ponto do mês com o espelho guardado.
- Fechamento da folha e importação do contador.
- Envio de foto grande pelo celular da loja.

## Próximas partes, na ordem sugerida

Já entregues na segunda auditoria: página inicial, menu com favoritos, visual e filial 360° (itens 5, 7 e parte do 8).

1. **Dinheiro:** alerta do cadastro de fornecedor no boleto casado, reimportação do Omie, mês da DRE sem despesa e caixa por dia.
2. **Ponto e RH:** afastamento, desligamento com data futura, troca de filial e jornada com data antiga.
3. **Acesso e LGPD:** os pontos da planilha marcados como segurança e LGPD.
4. **Lojas:** contagem de estoque sem internet e arquivos grandes nas telas que faltam.
5. **Página inicial e menu.**
6. **Chamados:** triagem, SLA, duplicados e quadro.
7. **Visual novo**, módulo por módulo.
8. **Funcionalidades novas**, começando pela central de aprovações e pela ficha 360° da filial.
