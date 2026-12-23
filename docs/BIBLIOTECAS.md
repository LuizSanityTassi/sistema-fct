# Bibliotecas copiadas para dentro do repositório

Quase tudo vem do npm (`package.json` e `package-lock.json`). Os arquivos abaixo são a exceção: código de terceiros, já
minificado, servido como arquivo estático. Ficam separados do código do portal e o ESLint não os analisa
(`globalIgnores` em `eslint.config.mjs`), porque não são escritos nem corrigidos aqui.

| Arquivo | Pacote | Versão | Licença | Usado em |
|---|---|---|---|---|
| `public/vendor/zxing.min.js` | `@zxing/library` | 0.21.3 | MIT | leitor de código de barras da contagem de estoque (`src/app/(app)/auditoria/estoque/contagem/[id]/camera.tsx`) |

Conferência feita em 22/12/2026: o arquivo é idêntico ao `umd/index.min.js` do pacote publicado no npm
(sha256 `d7cc8f69dd70bdcf3ac00c9ae572bf2acb9f4132ba379c72df842e4db918652d`).

## Por que não é importado como os outros

A câmera só é aberta na contagem de estoque, em celular, e o navegador que já tem `BarcodeDetector` nem usa o arquivo. Como
estático, ele só é baixado na hora e não pesa nas outras telas.

## Como atualizar

1. `npm pack @zxing/library@<versão>` numa pasta temporária e extrair `package/umd/index.min.js`.
2. Substituir `public/vendor/zxing.min.js`, conferir o sha256 e atualizar a tabela acima.
3. Testar a leitura de um código de barras em `/auditoria/estoque` com um celular que não tenha `BarcodeDetector` (iPhone).

Não editar o arquivo à mão: uma correção local some na próxima atualização e ninguém percebe.
