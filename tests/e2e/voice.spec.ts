import { expect, test } from "@playwright/test";

test("voice is hidden when the web flag is disabled", async ({ page }) => {
  test.skip(
    process.env.NEXT_PUBLIC_VOICE_ENABLED === "true",
    "Exercises the disabled build",
  );
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Ori Voice" })).toHaveCount(0);
});

test("voice keeps workspace actions behind confirmation on mobile", async ({
  page,
}) => {
  test.skip(
    process.env.NEXT_PUBLIC_VOICE_ENABLED !== "true",
    "Start web and API with voice enabled",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route("**/v1/voice/config", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), reply_available: true },
    });
  });
  await page.route("**/v1/voice/reply", async (route) => {
    const headers = {
      "Access-Control-Allow-Origin": "http://127.0.0.1:43100",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type, authorization",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    await route.fulfill({
      contentType: "text/event-stream",
      headers,
      body: 'event: delta\ndata: "A concise"\n\nevent: delta\ndata: " reply."\n\nevent: completed\ndata: null\n\n',
    });
  });
  await page.addInitScript(() => {
    class SyntheticRecognition {
      onstart?: () => void;
      onresult?: (event: {
        resultIndex: number;
        results: { 0: { transcript: string }; isFinal: boolean }[];
      }) => void;
      onend?: () => void;
      start() {
        setTimeout(() => {
          this.onstart?.();
          this.onresult?.({
            resultIndex: 0,
            results: [
              { 0: { transcript: "Show available commands" }, isFinal: true },
            ],
          });
          this.onend?.();
        }, 0);
      }
      abort() {}
      stop() {
        this.onend?.();
      }
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: SyntheticRecognition,
      configurable: true,
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Ori Voice" }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Speak responses").uncheck();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Talk", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("show open tasks");
  const title = `Voice review ${Date.now()}`;
  const input = page.getByRole("textbox", { name: "Type a voice message" });
  await input.fill(`Create a task called ${title}`);
  await page.getByRole("button", { name: "Send voice message" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("Action cancelled.");
  await input.fill(`Create a task called ${title}`);
  await page.getByRole("button", { name: "Send voice message" }).click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("log")).toContainText(`Created task: ${title}`);
  await input.fill("Open tasks");
  await page.getByRole("button", { name: "Send voice message" }).click();
  const workspace = page.getByRole("tabpanel", { name: "Tasks" });
  await expect(workspace).toBeVisible();
  await expect(
    workspace.getByRole("heading", { name: title, exact: true }),
  ).toHaveCount(1);
  await input.fill("Why is the moon bright?");
  await page.getByRole("button", { name: "Send voice message" }).click();
  await expect(page.getByRole("log")).toContainText("A concise reply.");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "End", exact: true }).click();
  await expect(page.getByRole("button", { name: "Ori Voice" })).toBeFocused();
});
