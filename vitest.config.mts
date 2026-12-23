import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const caminho = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Dois conjuntos: regras e componentes (rápidos, sem banco) e banco (Postgres local com as migrações do projeto).
export default defineConfig({
  resolve: {
    alias: {
      "@": caminho("./src"),
      // "server-only" só existe dentro do Next; nos testes ele não faz nada
      "server-only": caminho("./testes/apoio/vazio.ts"),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: { name: "unidade", environment: "node", include: ["testes/unidade/**/*.test.ts"], env: { TZ: "UTC" } },
      },
      {
        extends: true,
        test: { name: "componentes", environment: "happy-dom", include: ["testes/componentes/**/*.test.tsx"], setupFiles: ["testes/apoio/componentes.ts"], testTimeout: 20_000, env: { TZ: "UTC" } },
      },
      {
        extends: true,
        test: { name: "banco", environment: "node", include: ["testes/banco/**/*.test.ts"], globalSetup: ["testes/apoio/banco-global.ts"], fileParallelism: false, testTimeout: 60_000, hookTimeout: 120_000, env: { TZ: "UTC" } },
      },
    ],
  },
});
