import { defineConfig } from "vitest/config";
import { resolve }      from "path";
import { config }       from "dotenv";
import { existsSync }   from "fs";

// Load integration env — prefer .env.test.integration, fallback to .env
const intEnvPath = resolve(__dirname, ".env.test.integration");
const devEnvPath = resolve(__dirname, ".env");

if (existsSync(intEnvPath)) {
  config({ path: intEnvPath });
} else if (existsSync(devEnvPath)) {
  config({ path: devEnvPath });
}

export default defineConfig({
  test: {
    globals:     true,
    environment: "node",
    pool:        "forks",
    include: [
      "src/__tests__/integration/**/*.test.ts",
      "src/**/integration/**/*.test.ts",
    ],
    exclude:         ["node_modules/**"],
    passWithNoTests: false,
    reporters:       ["verbose"],
    testTimeout:     30_000,
    hookTimeout:     30_000,
    sequence: {
      concurrent: false,
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      exclude: [
        "node_modules/**",
        "src/__tests__/**",
        "src/scripts/**",
        "src/config/sentry.ts",
        "src/config/firebase.ts",
      ],
    },
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },
});
