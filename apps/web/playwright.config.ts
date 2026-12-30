import { fileURLToPath } from "node:url";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const workspaceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const productionBuild = process.env.ORI_E2E_PRODUCTION_BUILD === "1";
const oidc = process.env.ORI_E2E_OIDC === "1";
const issuer = "http://127.0.0.1:43102";
const browser = process.env.ORI_E2E_BROWSER ?? "chromium";
const profiles = {
  chromium: { ...devices["Desktop Chrome"] },
  chrome: { ...devices["Desktop Chrome"], channel: "chrome" },
  msedge: { ...devices["Desktop Edge"], channel: "msedge" },
  firefox: { ...devices["Desktop Firefox"] },
  webkit: { ...devices["Desktop Safari"] },
};
if (browser !== "all" && !Object.hasOwn(profiles, browser))
  throw new Error(`Unsupported ORI_E2E_BROWSER: ${browser}`);

export default defineConfig({
  testDir: "../../tests/e2e",
  testMatch: oidc ? "**/oidc.spec.ts" : "**/*.spec.ts",
  testIgnore: oidc ? [] : "**/oidc.spec.ts",
  fullyParallel: false,
  // Development flows share a browser identity and a disposable database.
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:43100",
    trace: oidc ? "off" : "on-first-retry",
  },
  projects: Object.entries(profiles)
    .filter(([name]) => browser === "all" || name === browser)
    .map(([name, use]) => ({ name, use })),
  webServer: [
    {
      command: "uv run uvicorn ori_api.main:app --host 127.0.0.1 --port 43101",
      env: {
        ORI_ENV: "test",
        ORI_WEB_ORIGIN: "http://127.0.0.1:43100",
        ORI_AUTH_PROVIDER: oidc ? "oidc" : "development",
        ORI_OIDC_ISSUER: oidc ? issuer : "",
        ORI_OIDC_JWKS_URL: oidc ? `${issuer}/keys` : "",
        ORI_OIDC_AUDIENCE: "ori-api-test",
      },
      cwd: workspaceRoot,
      url: "http://127.0.0.1:43101/health",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `pnpm --filter @ori/web exec next ${productionBuild ? "start" : "dev"} --hostname 127.0.0.1 --port 43100`,
      env: {
        NEXT_PUBLIC_API_URL: "http://127.0.0.1:43101",
        NEXT_PUBLIC_ORI_AUTH_PROVIDER: oidc ? "oidc" : "development",
        NEXT_PUBLIC_ORI_OIDC_AUTHORITY: issuer,
        NEXT_PUBLIC_ORI_OIDC_CLIENT_ID: "ori-browser-test",
        NEXT_PUBLIC_ORI_OIDC_API_SCOPE: "access_as_user",
      },
      cwd: workspaceRoot,
      url: "http://127.0.0.1:43100",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "uv run python -m ori_api.worker",
      env: { ORI_ENV: "test", ORI_AUTH_PROVIDER: "development" },
      cwd: workspaceRoot,
      wait: { stderr: /ORI worker started/ },
      timeout: 30_000,
    },
    ...(oidc
      ? [
          {
            command:
              "uv run uvicorn oidc_issuer:app --app-dir tests/fixtures --host 127.0.0.1 --port 43102 --no-access-log",
            env: { ORI_ENV: "test" },
            cwd: workspaceRoot,
            url: `${issuer}/.well-known/openid-configuration`,
            reuseExistingServer: false,
            timeout: 30_000,
          },
        ]
      : []),
  ],
});
