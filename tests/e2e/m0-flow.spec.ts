import { expect, test } from "@playwright/test";

test("browser reaches the persisted intelligence boundary and survives refresh", async ({ page }) => {
  const message = `browser proof ${Date.now()}`;

  await page.goto("/");
  await expect(page).toHaveTitle("ORI");
  await expect(page.getByLabel("Message ORI")).toBeEnabled();

  await page.getByLabel("Message ORI").fill(message);
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.locator('[data-role="user"]').filter({ hasText: message })).toBeVisible();
  await expect(
    page.locator('[data-role="assistant"]:not([data-streaming])').filter({ hasText: `ORI received: ${message}` }),
  ).toBeVisible();

  await page.reload();
  await expect(page.locator('[data-role="user"]').filter({ hasText: message })).toBeVisible();
  await expect(
    page.locator('[data-role="assistant"]').filter({ hasText: `ORI received: ${message}` }),
  ).toBeVisible();
});
