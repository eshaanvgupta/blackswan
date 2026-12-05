import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude:
      process.env.RUN_LIVE_API_TESTS === "1"
        ? ["tests/e2e/**"]
        : ["tests/e2e/**", "tests/integration/live-api.test.ts"],
    testTimeout: 30_000,
    reporters: ["default"],
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "."),
      "server-only": path.resolve(import.meta.dirname, "tests/mocks/server-only.ts"),
    },
  },
});
