import { fileURLToPath } from "node:url";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const workspaceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

export default defineConfig({
  testDir: "../../tests/e2e",
  fullyParallel: false,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:43100",
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "uv run uvicorn ori_api.main:app --host 127.0.0.1 --port 43101",
      env: { ORI_ENV: "test", ORI_WEB_ORIGIN: "http://127.0.0.1:43100" },
      cwd: workspaceRoot,
      url: "http://127.0.0.1:43101/health",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command:
        "pnpm --filter @ori/web exec next dev --hostname 127.0.0.1 --port 43100",
      env: { NEXT_PUBLIC_API_URL: "http://127.0.0.1:43101" },
      cwd: workspaceRoot,
      url: "http://127.0.0.1:43100",
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
