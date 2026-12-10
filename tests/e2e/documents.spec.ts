import { expect, test } from "@playwright/test";

test("native worker processes a browser upload and removes it on deletion", async ({
  page,
}) => {
  const name = `native-worker-${Date.now()}.txt`;
  await page.goto("/");
  await page.getByRole("tab", { name: "Documents" }).click();
  await page.getByLabel("Choose a document").setInputFiles({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from(
      "This test uses a native filesystem, durable worker and PostgreSQL.",
    ),
  });
  const row = page
    .getByRole("list", { name: "Documents" })
    .getByRole("listitem")
    .filter({ hasText: name });
  await expect(row.getByText("Ready to reference")).toBeVisible({
    timeout: 20_000,
  });
  await page.reload();
  await page.getByRole("tab", { name: "Documents" }).click();
  await expect(row.getByText("Ready to reference")).toBeVisible();
  await row.getByRole("button", { name: `Delete ${name}` }).click();
  await expect(row).toHaveCount(0);
});
