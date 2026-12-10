import { expect, test } from "@playwright/test";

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
