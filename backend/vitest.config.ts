import { defineConfig } from "vitest/config";
import { resolve } from "path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    pool: "threads",
    include: ["src/__tests__/**/*.test.ts"],
    exclude: [
      "src/__tests__/integration/**",
      "node_modules/**",
    ],
    testTimeout: 10_000,
    hookTimeout: 10_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html"],
      exclude: [
        "node_modules/**",
        "src/__tests__/**",
        "src/test-utils/**",
        "src/scripts/**",
        "src/config/sentry.ts",
        "src/config/firebase.ts",
        "src/utils/logger.ts",
        "src/utils/alerts.ts",
        "src/config/database.ts",
        "src/config/redis.ts",
        "src/config/socket.ts",
        "src/config/index.ts",
        "src/config/payments.ts",
        "src/app.ts",
        "src/server.ts",
        "src/run.ts",
        "src/utils/gracefulShutdown.ts",
        "src/routes/**",
        "src/controllers/**",
        "src/middleware/**",
        "src/queues/**",
        "src/types/**",
        "src/monitoring/**",
        "src/security/**",
        "migrations/**",
      ],
      thresholds: {
        statements: 90,
        branches: 79,
        functions: 90,
        lines: 90,
        perFile: false,
      },
    },
    setupFiles: [],
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },
});
