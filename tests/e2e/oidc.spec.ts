import { expect, test } from "@playwright/test";

test("requires a bearer token for structured intent even with a development header", async ({
  request,
}) => {
  const api = process.env.ORI_E2E_API_URL ?? "http://127.0.0.1:43101";
  const response = await request.post(api + "/v1/voice/intent", {
    headers: { "X-Dev-User": "synthetic-unverified-user" },
    data: { transcript: "Find my notes", language: "en-IN" },
  });
  expect(response.status()).toBe(401);
});

test("sign in, persist a streamed turn, sign out, and isolate accounts", async ({
  page,
}) => {
  const content = `private browser turn ${Date.now()}`;
  const compose = page.getByLabel("Message ORI");
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  const signOut = page.getByRole("button", { name: "Sign out", exact: true });
  await page.goto("/");
  await expect(signIn).toBeVisible();
  await expect(compose).toHaveCount(0);
  await signIn.click();
  await page.getByRole("link", { name: "Sign in as Alice" }).click();
  await expect(compose).toBeEnabled();
  await compose.fill(content);
  await page.getByRole("button", { name: "Send" }).click();
  const saved = page
    .locator('[data-role="assistant"]:not([data-streaming])')
    .filter({ hasText: content });
  await expect(saved).toBeVisible();
  await page.reload();
  await expect(saved).toBeVisible();
  await signOut.click();
  await expect(signIn).toBeVisible();
  await expect(compose).toHaveCount(0);
  await signIn.click();
  await page.getByRole("link", { name: "Sign in as Bob" }).click();
  await expect(compose).toBeEnabled();
  await expect(saved).toHaveCount(0);
  await expect(
    page.getByRole("list", { name: "Chat history" }).getByText(content),
  ).toHaveCount(0);
});

test("signing out closes an active voice session", async ({ page }) => {
  test.skip(
    process.env.NEXT_PUBLIC_VOICE_ENABLED !== "true",
    "Voice is disabled",
  );
  await page.addInitScript(() => {
    class SyntheticRecognition {
      onstart?: () => void;
      start() {
        this.onstart?.();
      }
      abort() {
        sessionStorage.setItem("voice-synthetic-aborted", "true");
      }
      stop() {}
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: SyntheticRecognition,
      configurable: true,
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Sign in as Alice" }).click();
  await page.getByRole("button", { name: "Ori Voice", exact: true }).click();
  await page.getByRole("button", { name: "Talk", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Ori Voice" }).getByRole("status"),
  ).toHaveText("Listening");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Ori Voice", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem("voice-synthetic-aborted"),
    ),
  ).toBe("true");
});
