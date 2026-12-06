import { execSync } from "node:child_process";
import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

process.env.RUN_LIVE_API_TESTS = "1";
execSync("pnpm exec vitest run tests/integration/live-api.test.ts", {
  stdio: "inherit",
  env: process.env,
});
