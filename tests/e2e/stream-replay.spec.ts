import { expect, test } from "@playwright/test";

test("reconnects after a truncated stream and reconciles the persisted answer", async ({
  page,
}) => {
  const content = `reconnect proof ${Date.now()}`;
  let cursor = "";
  let attempts = 0;
  await page.route("**/v1/turns/*/events", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    attempts++;
    if (attempts > 1) {
      expect(route.request().headers()["last-event-id"]).toBe(cursor);
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const frames = (await response.text()).split("\n\n");
    const firstDelta = frames.findIndex((frame) =>
      frame.includes("event: assistant.delta"),
    );
    expect(firstDelta).toBeGreaterThanOrEqual(0);
    cursor = /^id: (.+)$/m.exec(frames[firstDelta])?.[1] ?? "";
    expect(cursor).toBeTruthy();
    await route.fulfill({
      response,
      body: frames.slice(0, firstDelta + 1).join("\n\n") + "\n\n",
      headers: {
        "content-type": "text/event-stream",
        "access-control-allow-origin": "http://127.0.0.1:43100",
      },
    });
  });
  await page.goto("/");
  await page.getByTestId("new-chat-btn").click();
  const input = page.getByLabel("Message ORI");
  await input.fill(content);
  await page.getByRole("button", { name: "Send" }).click();
  const saved = page.locator('[data-role="assistant"]:not([data-streaming])');
  await expect(saved).toHaveCount(1);
  await expect(saved).toContainText(`ORI received: ${content}`);
  expect(attempts).toBe(2);
});
