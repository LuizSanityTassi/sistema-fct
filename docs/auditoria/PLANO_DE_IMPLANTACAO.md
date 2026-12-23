# Plano de implantação

Primeira entrega da auditoria. Vale também de modelo para as próximas.

**Executado em 23/12/2026:** código no ar às 8h31 e migrações das 8h32 às 8h36, todas sem erro. Entrou junto a 0132, que estava no repositório e nunca tinha sido aplicada. A estrutura do banco ficou igual à do ensaio e as contagens de antes e depois bateram.

## Ordem

1. **Código primeiro.** Junta o PR na `main` e espera a implantação de produção ficar pronta na Vercel.
2. **Migrações depois**, da 0231 à 0373, na ordem do número, uma por vez.
3. **Conferência** (abaixo).

O código novo funciona com o banco antigo e com o novo. O contrário não vale: com o código antigo, as migrações 0235, 0250, 0291, 0370 e 0373 fazem telas falharem ou deixam convidados desativados.

## Horário

- A carga inicial da 0231 lê todos os boletos já conciliados e leva perto de meio minuto, segurando a gravação de conciliações. Rodar longe das 9h10, 9h40, 13h10 e 13h40 (conciliação e envio ao Omie).
- As outras levam menos de um segundo cada.
- À noite, evitar 20h, 20h30, 22h, 22h30 e 0h (leituras do Omie).

## Migrações

| Nº | O que faz | Depende de |
|---|---|---|
| 0231 | Tabela com a última versão de cada boleto, para a lista de Fornecedores | código |
| 0232 | Recursos que a empresa liga ou desliga | |
| 0233 | Reimportar um mês antigo da DRE mantém as filiais que ficaram de fora | |
| 0235 | Dados do sócio só para administrador e RH | código |
| 0236 | Conferência dos computadores que ativam o leitor de digital | 0232 |
| 0237 | Entrada de arquivos grandes no Storage | |
| 0238 | Registro de cada rodada dos robôs | |
| 0240 | Painel de filiais: ASO conta pessoa, conciliação vencida não conta | |
| 0241 | Filiais com ponto a fechar | |
| 0250 | Dados pessoais do funcionário só para administrador e RH | código |
| 0251 | Troca de salário inteira, sem deixar a pessoa sem salário | |
| 0260 | Relógio de ponto: quem opera, uma marcação por vez, turno da noite | |
| 0261 | Mês fechado protegido e espelho guardado | |
| 0262 | Publicar a escala troca a oficial de uma vez | |
| 0270 | Soma de todas as sangrias do período | |
| 0271 | Anexo só sai do Storage depois do registro | 0232 |
| 0290 | Chamado ligado ao equipamento | |
| 0291 | Dados de rede do equipamento só para administrador e TI | código |
| 0310 | Troca dos números de venda do dia inteira ou nenhuma | |
| 0330 | Lançamentos da DRE inteiros ou nenhum | 0232 |
| 0340 | Fluxo de caixa: uma gravação por vez | |
| 0350 | Aviso de banco, CNPJ ou fornecedor novo fica até alguém liberar | |
| 0351 | Boleto encontrado pelo código de barras | 0231 |
| 0370 | Conta criada fora do convite nasce desativada | código |
| 0371 | Conta desativada perde o acesso na hora | |
| 0372 | Regras antigas de acesso alinhadas entre arquivos e banco | |
| 0373 | Trilha de auditoria com autor, gravada pelo banco | código |

Não existe a 0234. As 0224 e 0230 já estavam em produção.

A segunda auditoria (0375 a 0384) tem a ordem e as conferências de cada parte em [AUDITORIA_SEGUNDA_RODADA.md](AUDITORIA_SEGUNDA_RODADA.md).

## Antes de publicar

- [ ] `npm run tipos`, `npm run lint`, `npm test`, `npm run test:banco` e `npm run build` sem erro
- [ ] Migrações ensaiadas numa cópia da estrutura atual de produção, duas vezes
- [ ] Telas abertas com os cargos fictícios antes e depois das migrações
- [ ] Nada real no que vai subir: o repositório é público

## Depois de publicar

- [ ] Implantação da Vercel pronta e sem erro novo nos registros
- [ ] Estrutura do banco igual à do ensaio
- [ ] Fornecedores, Compras, Pendências e Chamados abrem
- [ ] Batida de ponto registrada no relógio
- [ ] Conciliação das 9h10 e envio das 9h40 do dia seguinte com resultado normal
