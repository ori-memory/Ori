import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const api = "http://127.0.0.1:43101";
const enabled = process.env.NEXT_PUBLIC_VOICE_ENABLED === "true";
test.use({ timezoneId: "Asia/Kolkata" });
test.beforeEach(() =>
  test.skip(!enabled, "This journey requires the enabled voice panel"),
);

async function openVoice(page: Page, configure?: () => Promise<void>) {
  const headers = { "x-dev-user": `voice-stabilization-${randomUUID()}` };
  await page.route(`${api}/v1/**`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.continue();
    await route.continue({
      headers: { ...route.request().headers(), ...headers },
    });
  });
  await configure?.();
  await page.goto("/");
  await page.getByRole("button", { name: "Ori Voice" }).click();
  const log = page.getByRole("log");
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await settings.click();
  await page.getByLabel("Speak responses").uncheck();
  await settings.click();
  const input = page.getByRole("textbox", { name: "Type a voice message" });
  return {
    log,
    settings,
    headers,
    preview: page.locator('[aria-label="Action preview"]'),
    async send(text: string) {
      await input.fill(text);
      await page.getByRole("button", { name: "Send voice message" }).click();
    },
    async records(path: string): Promise<Record<string, unknown>[]> {
      const response = await page.request.get(`${api}/v1/${path}`, { headers });
      expect(response.ok()).toBe(true);
      return response.json();
    },
    async receipt(text: string) {
      const response = page.waitForResponse(
        (reply) =>
          reply.url() === `${api}/v1/voice/actions` &&
          reply.request().method() === "POST",
      );
      await this.send(text);
      const completed = await response;
      expect(completed.status()).toBe(201);
      const value = await completed.json();
      await expect(this.preview).toContainText(value.title);
      return value as { id: string; title: string; when?: string };
    },
  };
}

test("corrects task and reminder times on the same local date and invalidates old receipts", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const voice = await openVoice(page);
  const tomorrowAt = (hour: number) =>
    page.evaluate((hour) => {
      const date = new Date();
      date.setDate(date.getDate() + 1);
      date.setHours(hour, 0, 0, 0);
      return date.toISOString();
    }, hour);
  await voice.send("Create a task.");
  await expect(voice.log).toContainText(
    "What would you like to call the task?",
  );
  await voice.send("Complete my machine learning assignment.");
  await expect(voice.log).toContainText("When is it due?");
  const originalTask = await voice.receipt("Tomorrow at 6 PM.");
  expect(new Date(originalTask.when!).toISOString()).toBe(await tomorrowAt(18));
  const task = await voice.receipt("Actually make it 7 PM.");
  expect(task.id).not.toBe(originalTask.id);
  expect(new Date(task.when!).toISOString()).toBe(await tomorrowAt(19));
  const staleTask = await page.request.post(
    `${api}/v1/voice/actions/${originalTask.id}/confirm`,
    { headers: voice.headers },
  );
  expect(staleTask.status()).toBe(409);
  await voice.send("Confirm.");
  await expect(voice.log).toContainText(
    "Created task: Complete my machine learning assignment.",
  );
  const tasks = await voice.records("tasks");
  expect(tasks).toMatchObject([{ title: task.title }]);
  expect(new Date(String(tasks[0].due_at)).toISOString()).toBe(
    await tomorrowAt(19),
  );

  const originalReminder = await voice.receipt(
    "Remind me to attend the project meeting tomorrow at 10 AM.",
  );
  expect(new Date(originalReminder.when!).toISOString()).toBe(
    await tomorrowAt(10),
  );
  const reminder = await voice.receipt("Change it to 11 AM.");
  expect(reminder.id).not.toBe(originalReminder.id);
  expect(new Date(reminder.when!).toISOString()).toBe(await tomorrowAt(11));
  const staleReminder = await page.request.post(
    `${api}/v1/voice/actions/${originalReminder.id}/confirm`,
    { headers: voice.headers },
  );
  expect(staleReminder.status()).toBe(409);
  await voice.send("Confirm.");
  await expect(voice.log).toContainText(
    "Created reminder: attend the project meeting.",
  );
  const reminders = await voice.records("reminders");
  expect(reminders).toMatchObject([{ title: reminder.title }]);
  expect(new Date(String(reminders[0].remind_at)).toISOString()).toBe(
    await tomorrowAt(11),
  );
});

test("cancels the goal and stores the complete sentence dictated as a note", async ({
  page,
}) => {
  const voice = await openVoice(page);
  await voice.receipt("Create a goal to learn Spring Boot.");
  await voice.send("Cancel it.");
  await expect(voice.log).toContainText("Action cancelled.");
  expect(await voice.records("goals")).toEqual([]);

  await voice.send("Create a note.");
  await expect(voice.log).toContainText(
    "What would you like to call the note?",
  );
  const content =
    "Today I completed the voice agent integration, tested the application and fixed three issues.";
  await voice.receipt(content);
  await expect(voice.preview).toContainText(content);
  await voice.send("Confirm.");
  await expect(voice.log).toContainText("Created note:");
  expect(await voice.records("notes")).toMatchObject([{ content }]);
});

test("explains the second displayed task via the owner-scoped API and clarifies an out-of-range reference", async ({
  page,
}) => {
  const voice = await openVoice(page);
  for (const title of ["Study fixture alpha", "Study fixture beta"]) {
    const response = await page.request.post(`${api}/v1/tasks`, {
      headers: voice.headers,
      data: { title, description: `Details for ${title}` },
    });
    expect(response.ok()).toBe(true);
  }
  await voice.send("Show my pending tasks.");
  const tasks = await voice.records("tasks");
  const second = tasks[1];
  await expect(voice.log).toContainText(`2. ${second.title}`);
  const details = page.waitForResponse(
    (response) => response.url() === `${api}/v1/tasks/${second.id}`,
  );
  await voice.send("Tell me more about the second one.");
  expect((await details).status()).toBe(200);
  await expect(voice.log).toContainText(String(second.description));
  await voice.send("Tell me more about the tenth one.");
  await expect(voice.log).toContainText("Which task?");
});

test("retries a confirmation when the connection drops after the database commits", async ({
  page,
}) => {
  const voice = await openVoice(page);
  const receipt = await voice.receipt(
    "Create a task called Recover the confirmation.",
  );
  const endpoint = `${api}/v1/voice/actions/${receipt.id}/confirm`;
  let forwarded = 0;
  await page.route(endpoint, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const response = await route.fetch({
      headers: { ...route.request().headers(), ...voice.headers },
    });
    expect(response.status()).toBe(200);
    forwarded++;
    if (forwarded === 1) return route.abort("connectionreset");
    await route.fulfill({ response });
  });
  await voice.send("Confirm.");
  await expect(
    page.locator("#ori-voice-panel").getByRole("alert"),
  ).toContainText(/network|connection|request/iu);
  expect(await voice.records("tasks")).toHaveLength(1);
  await voice.send("Confirm.");
  await expect(voice.log).toContainText(
    "Created task: Recover the confirmation.",
  );
  const replay = await page.request.post(endpoint, { headers: voice.headers });
  expect(replay.status()).toBe(200);
  const records = await voice.records("tasks");
  expect(records).toHaveLength(1);
  expect(records[0].id).toBe((await replay.json()).record_id);
  expect(forwarded).toBe(2);
});

test("stops simulated playback, accepts a replacement request and recovers from provider unavailability", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: Object.assign(new EventTarget(), {
        getVoices: () => [],
        speak(utterance: SpeechSynthesisUtterance) {
          utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
        },
        cancel() {
          document.body.dataset.voiceCancelled = "true";
        },
      }),
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: class {},
    });
  });
  const voice = await openVoice(page, async () => {
    await page.route(`${api}/v1/voice/config`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), reply_available: true },
      });
    });
    await page.route(`${api}/v1/voice/reply`, async (route) => {
      const headers = {
        "Access-Control-Allow-Origin": "http://127.0.0.1:43100",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers":
          "content-type, authorization, x-dev-user",
      };
      if (route.request().method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      await route.fulfill({
        headers,
        contentType: "text/event-stream",
        body: 'event: failed\ndata: {"code":"voice_provider_unavailable","message":"The voice provider is unavailable.","status":503}\n\n',
      });
    });
  });
  await voice.settings.click();
  await page.getByLabel("Speak responses").check();
  await voice.settings.click();
  await voice.send("What can Ori do?");
  const panel = page.locator("#ori-voice-panel");
  await expect(panel.getByRole("status")).toHaveText("Speaking");
  await panel.getByRole("button", { name: "Interrupt", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Stopped");
  await expect(page.locator("body")).toHaveAttribute(
    "data-voice-cancelled",
    "true",
  );
  await voice.settings.click();
  await page.getByLabel("Speak responses").uncheck();
  await voice.settings.click();
  await voice.send("Explain recency bias.");
  await expect(panel.getByRole("alert")).toContainText(
    "The voice provider is unavailable.",
  );
  await voice.send("Show my pending tasks.");
  await expect(voice.log).toContainText("No open tasks.");
});
