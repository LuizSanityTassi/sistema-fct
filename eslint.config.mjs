import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // bibliotecas de terceiros já minificadas (código que não é nosso; origem e versão em docs/BIBLIOTECAS.md)
    "public/vendor/**",
    // banco e arquivos da homologação local
    ".homologacao/**",
  ]),
  {
    // o agente do WhatsApp roda solto num PC, com Node puro e sem empacotador: o package.json dele é CommonJS, onde require é o jeito de importar
    files: ["scripts/agente-whatsapp/*.js"],
    languageOptions: { sourceType: "commonjs" },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
]);

export default eslintConfig;
