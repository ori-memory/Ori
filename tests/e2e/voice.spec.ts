import { expect, test } from "@playwright/test";

const voiceEnabled = process.env.NEXT_PUBLIC_VOICE_ENABLED === "true";

test("voice is hidden when the web flag is disabled", async ({ page }) => {
  test.skip(
    process.env.NEXT_PUBLIC_VOICE_ENABLED === "true",
    "Exercises the disabled build",
  );
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Ori Voice" })).toHaveCount(0);
});

test("offers explicit Groq recording when browser speech goes undetected", async ({
  page,
}) => {
  test.skip(!voiceEnabled, "Start web and API with voice enabled");
  await page.addInitScript(() => {
    class RecordingAudioContext {
      get audioWorklet() {
        return {};
      }
    }
    class SilentRecognition {
      onerror?: (event: { error: string }) => void;
      start() {
        this.onerror?.({ error: "no-speech" });
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: SilentRecognition,
    });
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: RecordingAudioContext,
    });
    Object.defineProperty(window, "AudioWorkletNode", {
      configurable: true,
      value: class {},
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: () => Promise.reject(new Error("Unexpected capture")),
      },
    });
  });
  await page.route("**/v1/voice/config", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), transcription_available: true },
    });
  });
  let uploads = 0;
  await page.route(/\/v1\/voice\/transcribe(?:\?|$)/u, async (route) => {
    uploads++;
    await route.abort();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Ori Voice" }).click();
  await page.getByRole("button", { name: "Talk", exact: true }).click();
  const panel = page.getByRole("region", { name: "Ori Voice" });
  const recovery = page.getByRole("group", { name: "Microphone recovery" });
  await expect(panel.getByRole("alert")).toContainText(
    "No speech was detected",
  );
  await expect(
    recovery.getByRole("button", { name: "Record and send audio to Groq" }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Talk", exact: true }),
  ).toBeEnabled();
  expect(uploads).toBe(0);
});

test("records native speech API availability and preserves the typed fallback", async ({
  page,
  browser,
}, info) => {
  test.skip(!voiceEnabled, "Start web and API with voice enabled");
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/");
  const capabilities = await page.evaluate(() => ({
    secureContext: window.isSecureContext,
    mediaCaptureApi: Boolean(navigator.mediaDevices?.getUserMedia),
    browserRecognitionApi:
      "SpeechRecognition" in window || "webkitSpeechRecognition" in window,
    synthesisApi:
      "speechSynthesis" in window && "SpeechSynthesisUtterance" in window,
  }));
  console.info(
    "ORI Voice browser capabilities",
    info.project.name,
    browser.version(),
    JSON.stringify(capabilities),
  );
  expect(capabilities.secureContext).toBe(true);
  await page.getByRole("button", { name: "Ori Voice" }).click();
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await settings.click();
  await page.getByLabel("Speak responses").uncheck();
  if (process.env.ORI_E2E_PRODUCTION_BUILD === "1")
    await expect(page.getByLabel("Development diagnostics")).toHaveCount(0);
  await settings.click();
  await page
    .getByRole("textbox", { name: "Type a voice message" })
    .fill("What can Ori do?");
  await page.getByRole("button", { name: "Send voice message" }).click();
  await expect(page.getByRole("log")).toContainText("show open tasks");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(393);
});

test("collects title and deadline, replaces the receipt, and persists one task", async ({
  page,
}) => {
  test.skip(!voiceEnabled, "Start web and API with voice enabled");
  await page.goto("/");
  await page.getByRole("button", { name: "Ori Voice" }).click();
  const log = page.getByRole("log");
  const input = page.getByRole("textbox", { name: "Type a voice message" });
  async function send(value: string) {
    await input.fill(value);
    await page.getByRole("button", { name: "Send voice message" }).click();
  }

  const title = `Assignment review ${Date.now()}`;
  await send("Create a task");
  await expect(log).toContainText("What would you like to call the task?");
  await send(title);
  await expect(log).toContainText("When is it due?");
  await send("Tomorrow evening");
  const preview = page.locator('[aria-label="Action preview"]');
  await expect(preview).toContainText(title);
  const originalDate = await preview.locator("time").getAttribute("datetime");

  const replacement = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/v1/voice/actions"),
  );
  await send("Actually, make it Friday at 7 PM.");
  expect((await replacement).status()).toBe(201);
  await expect(preview.locator("time")).not.toHaveAttribute(
    "datetime",
    originalDate!,
  );
  await send("Confirm");
  await expect(log).toContainText(`Created task: ${title}`);
  await send("Show my pending tasks");
  await expect(log).toContainText(title);
  await send("Open tasks");
  await expect(
    page
      .getByRole("tabpanel", { name: "Tasks" })
      .getByRole("heading", { name: title, exact: true }),
  ).toHaveCount(1);
});

test("creates a goal, a dictated note and a corrected reminder through authenticated previews", async ({
  page,
}) => {
  test.skip(!voiceEnabled, "Start web and API with voice enabled");
  test.setTimeout(60_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Ori Voice" }).click();
  const log = page.getByRole("log");
  const input = page.getByRole("textbox", { name: "Type a voice message" });
  async function send(value: string) {
    await input.fill(value);
    await page.getByRole("button", { name: "Send voice message" }).click();
  }

  const suffix = Date.now();
  const goal = `Complete coursework ${suffix}`;
  const note = `Lab handover ${suffix}`;
  const reminder = `check sample tray ${suffix}`;
  const content = "Review the sample labels. Record the temperature. "
    .repeat(20)
    .trim();
  await send(`Create a goal called ${goal}`);
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(log).toContainText(`Created goal: ${goal}`);
  await send("Show my goals");
  await expect(log).toContainText(goal);
  await send("Show my goal progress");
  await expect(log).toContainText(/Goal statuses: [1-9]\d* active/);

  await send(`Create a note called ${note}`);
  await expect(log).toContainText("What should the note say?");
  await send(content);
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(log).toContainText(`Created note: ${note}`);
  await send(`Find notes about ${suffix}`);
  await expect(log).toContainText(note);

  await send(`Remind me to ${reminder} tomorrow at 9 am`);
  const preview = page.locator('[aria-label="Action preview"]');
  await expect(preview).toContainText(reminder);
  const originalDate = await preview.locator("time").getAttribute("datetime");
  await send("Move it to Friday at 4 PM");
  await expect(preview.locator("time")).not.toHaveAttribute(
    "datetime",
    originalDate!,
  );
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(log).toContainText(`Created reminder: ${reminder}`);
  await send("List my upcoming reminders");
  await expect(log).toContainText(reminder);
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
      "Access-Control-Allow-Origin":
        route.request().headers().origin ?? "http://127.0.0.1:43100",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type, authorization, x-dev-user",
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
