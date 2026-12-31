import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  installVoiceCoverage,
  recordVoiceCoverage,
  visibleNumber,
} from "./voice-coverage";

const api = process.env.ORI_E2E_API_URL ?? "http://127.0.0.1:43101";
test.skip(
  process.env.NEXT_PUBLIC_VOICE_ENABLED !== "true",
  "Requires the enabled voice configuration",
);

test.beforeEach(({ page }) => installVoiceCoverage(page));
test.afterEach(({ page }, info) => recordVoiceCoverage(page, info));

async function showPanel(page: Page) {
  await page.getByRole("button", { name: "Ori Voice", exact: true }).click();
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await settings.click();
  await page.getByRole("checkbox", { name: "Speak responses" }).uncheck();
  await settings.click();
}

async function openVoice(page: Page) {
  const headers = { "x-dev-user": "voice-productivity-" + randomUUID() };
  await page.route("**/v1/**", async (route) => {
    if (route.request().url().endsWith("/v1/voice/reply")) return route.abort();
    if (route.request().method() === "OPTIONS") return route.continue();
    return route.fallback({
      headers: { ...route.request().headers(), ...headers },
    });
  });
  await page.goto("/");
  await showPanel(page);
  return {
    headers,
    log: page.getByRole("log"),
    async say(command: string) {
      await page
        .getByRole("textbox", { name: "Type a voice message" })
        .fill(command);
      await page.getByRole("button", { name: "Send voice message" }).click();
    },
    async create(collection: string, data: Record<string, unknown>) {
      const response = await page.request.post(api + "/v1/" + collection, {
        headers,
        data,
      });
      expect(response.status()).toBe(201);
      return response.json();
    },
  };
}

test("saves a shortcut through explicit voice confirmation and reloads it for its owner", async ({
  page,
}) => {
  const voice = await openVoice(page);
  await voice.say("Click shortcuts");
  const editor = page.getByRole("region", { name: "Voice shortcuts" });
  await voice.say("Fill the shortcut name with Placement preparation");
  await expect(
    editor.getByRole("textbox", { name: "Shortcut name" }),
  ).toHaveValue("Placement preparation");
  await voice.say("Click create shortcut");
  await expect(voice.log).toContainText(
    "Ready to Create shortcut. Say confirm action or cancel action.",
  );
  await editor.getByRole("checkbox", { name: "Save to my account" }).check();
  await voice.say("Confirm action");
  await expect(voice.log).toContainText("That action changed or expired.");
  await voice.say("Click save shortcut to account");
  await expect(
    editor.getByRole("checkbox", { name: "Save to my account" }),
  ).not.toBeChecked();
  await voice.say("Click save shortcut to account");
  await expect(
    editor.getByRole("checkbox", { name: "Save to my account" }),
  ).toBeChecked();
  const read = (headers: Record<string, string>) =>
    page.request.get(api + "/v1/voice/shortcuts", { headers });
  expect(await (await read(voice.headers)).json()).toEqual([]);
  await voice.say("Click create shortcut");
  await voice.say("Confirm action");
  await expect(
    editor.getByText("Placement preparation", { exact: true }),
  ).toBeVisible();
  expect(await (await read(voice.headers)).json()).toMatchObject([
    { name: "Placement preparation", action: "tasks", enabled: true },
  ]);
  expect(
    await (await read({ "x-dev-user": "outside-" + randomUUID() })).json(),
  ).toEqual([]);

  await page.reload();
  await showPanel(page);
  await voice.say("Start my placement preparation");
  await expect(
    page.getByRole("tabpanel", { name: "Tasks", exact: true }),
  ).toBeVisible();
  await voice.say("Show shortcuts");
  const item = editor
    .getByRole("listitem")
    .filter({ hasText: "Placement preparation" });
  await voice.say("Click test");
  await expect(voice.log).toContainText(
    "Placement preparation runs Open tasks.",
  );
  await voice.say("Click edit shortcut Placement preparation");
  await expect(
    editor.getByRole("button", { name: "Save changes" }),
  ).toBeVisible();
  await voice.say("Set shortcut action to Open notes");
  await expect(editor.getByLabel("Shortcut action")).toHaveValue("notes");
  await voice.say("Click save changes");
  await voice.say("Confirm action");
  await expect(item).toContainText("Open notes");
  await voice.say("Click disable");
  await voice.say("Confirm action");
  await expect(
    item.getByRole("button", { name: "Run", exact: true }),
  ).toBeDisabled();
  await voice.say("Run shortcut Placement preparation");
  await expect(voice.log).toContainText("That shortcut is disabled.");
  await voice.say("Click enable");
  await voice.say("Confirm action");
  await expect(
    item.getByRole("button", { name: "Run", exact: true }),
  ).toBeEnabled();
  await voice.say("Click run");
  await expect(
    page.getByRole("tabpanel", { name: "Notes", exact: true }),
  ).toBeVisible();
  await item
    .getByRole("button", { name: "Delete shortcut", exact: true })
    .click();
  await expect(
    item.getByRole("button", { name: "Confirm delete shortcut" }),
  ).toBeVisible();
  await voice.say("Click keep shortcut");
  await expect(
    item.getByRole("button", { name: "Confirm delete shortcut" }),
  ).toHaveCount(0);
  await voice.say("Click delete shortcut");
  await expect(item).toBeVisible();
  expect(await (await read(voice.headers)).json()).toHaveLength(1);
  await voice.say("Wait, cancel the pending action.");
  await expect(voice.log).toContainText("Workspace action cancelled.");
  await voice.say("Click delete shortcut");
  await voice.say("Confirm action");
  await expect(item).toHaveCount(0);
  expect(await (await read(voice.headers)).json()).toEqual([]);
});

test("operates the home link, skip link and dismisses a failed workspace action", async ({
  page,
}) => {
  const voice = await openVoice(page);
  await voice.say("Click Skip to content");
  await expect(page).toHaveURL(/#main-content$/u);
  await expect(page.locator("#main-content")).toBeFocused();
  await voice.say("Click ORI home");
  await expect(page).toHaveURL(/\/$/u);
  if (
    !(await page
      .getByRole("textbox", { name: "Type a voice message" })
      .isVisible())
  )
    await showPanel(page);
  await page.route("**/v1/conversations", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fulfill({
      status: 503,
      json: {
        error: {
          code: "fixture_unavailable",
          message: "Synthetic conversation failure.",
        },
      },
    });
  });
  await voice.say("Show numbers");
  await voice.say(
    "Pick number " +
      (await visibleNumber(page, page.getByTestId("new-chat-btn"))),
  );
  await expect(voice.log).toContainText("Ready to New conversation.");
  await voice.say("Confirm action");
  const dismiss = page.getByRole("button", { name: "Dismiss error" });
  await expect(dismiss).toBeVisible();
  await voice.say("Click dismiss error");
  await expect(dismiss).toHaveCount(0);
});

test("changes panel layout and playback via voice and opens the activity disclosure", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const voice = {
      voiceURI: "fixture-english",
      name: "Fixture English",
      lang: "en-IN",
      localService: true,
      default: true,
    };
    const spoken: string[] = [];
    Object.assign(window, { oriVoicePreviewTest: spoken });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        constructor(readonly text: string) {}
      },
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [voice],
        addEventListener() {},
        removeEventListener() {},
        cancel() {},
        speak(utterance: SpeechSynthesisUtterance) {
          spoken.push(utterance.voice?.voiceURI ?? "");
          setTimeout(() => {
            utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
            utterance.onend?.(new Event("end") as SpeechSynthesisEvent);
          }, 0);
        },
      },
    });
  });
  const voice = await openVoice(page);
  await voice.say("Click full screen");
  const compact = page.getByRole("button", { name: "Compact", exact: true });
  await expect(compact).toHaveAttribute("aria-pressed", "true");
  await voice.say("Click compact");
  await expect(
    page.getByRole("button", { name: "Full screen", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  await voice.say("Click settings");
  await voice.say("Set playback voice to Fixture English (en-IN)");
  await expect(page.getByLabel("Playback voice")).toHaveValue(
    "fixture-english",
  );
  await voice.say("Click preview playback");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { oriVoicePreviewTest: string[] })
            .oriVoicePreviewTest,
      ),
    )
    .toEqual(["fixture-english", "fixture-english"]);
  await voice.say("Click settings");
  await voice.say("Click session activity");
  await expect(
    page.locator('details[open]:has([data-voice-control="voice.activity"])'),
  ).toBeVisible();
});

test("removes a draft attachment without sending it and confirms a document deletion", async ({
  page,
}) => {
  const voice = await openVoice(page);
  const fixture = {
    name: "voice-audit.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "Synthetic document for owner-scoped voice verification.",
    ),
  };
  const input = page.locator('form input[type="file"]');
  await expect(input).toHaveCount(1);
  await input.setInputFiles(fixture);
  const remove = page.getByRole("button", { name: "Remove voice-audit.txt" });
  await expect(remove).toBeVisible();
  await voice.say("Click remove voice-audit.txt");
  await expect(remove).toHaveCount(0);
  await voice.say("Open documents");
  await page.getByLabel("Choose a document").setInputFiles(fixture);
  const row = page
    .getByRole("list", { name: "Documents" })
    .getByRole("listitem")
    .filter({ hasText: fixture.name });
  await expect(row.getByText("Ready to reference")).toBeVisible({
    timeout: 20_000,
  });
  await voice.say("Delete first document");
  await expect(voice.log).toContainText("Say confirm action or cancel action.");
  await expect(row).toBeVisible();
  await voice.say("Confirm action");
  await expect(row).toHaveCount(0);
  const response = await page.request.get(api + "/v1/documents", {
    headers: voice.headers,
  });
  expect(response.ok()).toBe(true);
  expect(await response.json()).toEqual([]);
});

test("opens a persisted citation by voice and isolates its passage by owner", async ({
  page,
}) => {
  const voice = await openVoice(page);
  const project = resolve(__dirname, "../..");
  const fixture = resolve(project, "tests/fixtures/voice_citation.py");
  const data = JSON.parse(
    execFileSync(
      "uv",
      ["run", "python", fixture, voice.headers["x-dev-user"]],
      {
        cwd: project,
        encoding: "utf8",
        env: { ...process.env, ORI_ENV: "test" },
      },
    ),
  ) as { document: string; chunk: string };
  await page.reload();
  await showPanel(page);
  await voice.say("Click Voice citation fixture");
  await expect(
    page.getByRole("button", { name: "voice-source.txt", exact: true }),
  ).toBeVisible();
  await voice.say("Click voice-source.txt");
  const source = page.getByRole("dialog", { name: "Source: voice-source.txt" });
  await expect(source).toContainText(
    "Synthetic citation passage for browser verification.",
  );
  await expect(source).toContainText("page 2");
  const forbidden = await page.request.get(
    api + "/v1/documents/" + data.document + "/chunks/" + data.chunk,
    {
      headers: { "x-dev-user": "outside-" + randomUUID() },
    },
  );
  expect(forbidden.status()).toBe(404);
});

test("opens preparation sources and explains an opt-in suggestion without writing", async ({
  page,
}) => {
  const voice = await openVoice(page);
  await voice.create("tasks", {
    title: "Practice interview questions",
    due_at: new Date(Date.now() + 3_600_000).toISOString(),
  });
  await voice.create("notes", {
    title: "Interview checklist",
    content: "Review the portfolio.",
  });
  await voice.say("What should I focus on?");
  await expect(voice.log).toContainText(
    "Enable focus suggestions in Voice settings",
  );
  await voice.say("Click settings");
  await expect(
    page.getByRole("checkbox", {
      name: "Enable focus suggestions for this session",
    }),
  ).toBeVisible();
  await voice.say("Click enable focus suggestions");
  await expect(
    page.getByRole("checkbox", {
      name: "Enable focus suggestions for this session",
    }),
  ).toBeChecked();
  await voice.say("Click settings");
  await voice.say("Click focus suggestions");
  const suggestions = page.getByRole("region", {
    name: "Focus suggestions",
    exact: true,
  });
  await expect(suggestions).toContainText("Practice interview questions");
  await voice.say("Why are you recommending this?");
  await expect(voice.log).toContainText(
    "Its saved deadline is within 24 hours.",
  );
  await voice.say("Dismiss this suggestion");
  await expect(suggestions).toHaveCount(0);
  await voice.say("Help me prepare for my interview");
  const plan = page.getByRole("region", { name: "Preparation plan" });
  await expect(plan).toContainText("Interview checklist");
  await expect(plan).toContainText("Practice interview questions");
  await expect(
    plan.getByRole("button", { name: "Accept plan" }),
  ).toBeDisabled();
  await voice.say("Click Interview checklist");
  await expect(
    page.getByRole("tabpanel", { name: "Notes", exact: true }),
  ).toBeVisible();
  await expect(voice.log).toContainText("Opened Interview checklist.");
  await voice.say("Turn this note into a revision task");
  await expect(
    page.getByRole("button", { name: "Confirm", exact: true }),
  ).toBeVisible();
  await voice.say("Wait, cancel the pending action.");
  const response = await page.request.get(api + "/v1/tasks", {
    headers: voice.headers,
  });
  const tasks = await response.json();
  expect(tasks).toMatchObject([{ title: "Practice interview questions" }]);
  expect(tasks).toHaveLength(1);
});

test("carries availability, language and a selected session through a preparation draft", async ({
  page,
}) => {
  const voice = await openVoice(page);
  await voice.create("tasks", {
    title: "Review operating systems for my interview",
  });
  await voice.say("I need to prepare for my interview.");
  const draft = page.getByRole("region", { name: "Preparation plan" });
  await expect(draft).toContainText(
    "Review operating systems for my interview",
  );
  await voice.say("Three hours tomorrow");
  await expect(voice.log).toContainText(
    "Available time set to 180 minutes. When can you start?",
  );
  await voice.say("Switch to Hindi");
  await expect(draft).toBeVisible();
  await voice.say("Start the plan at 9 am");
  await voice.say("Focus more on operating systems");
  await voice.say("Allocate 25 minutes to operating systems");
  const blocks = draft.getByRole("region", { name: "Proposed time blocks" });
  await expect(blocks).toContainText("Review operating systems");
  await voice.say("Move the last session to 10 am");
  await expect(voice.log).toContainText(
    /Moved Review operating systems for my interview to .*10:00/u,
  );
  await voice.say("That looks good, save it.");
  await expect(
    page.getByRole("button", { name: "Confirm", exact: true }),
  ).toBeVisible();
  const notes = async () =>
    (
      await page.request.get(api + "/v1/notes", { headers: voice.headers })
    ).json();
  expect(await notes()).toEqual([]);
  await voice.say("No, leave it pending");
  await expect(voice.log).toContainText(
    "The action is still waiting for confirmation.",
  );
  expect(await notes()).toEqual([]);
  await voice.say("Confirm action");
  await expect
    .poll(notes)
    .toMatchObject([
      { title: expect.stringContaining("Preparation for interview") },
    ]);
});

test("recovers the reported Telugu task-list substitution from browser speech", async ({
  page,
}) => {
  await page.addInitScript(() => {
    class Recognition {
      onstart?: () => void;
      onresult?: (event: {
        resultIndex: number;
        results: { 0: { transcript: string }; isFinal: boolean }[];
      }) => void;
      start() {
        this.onstart?.();
        this.onresult?.({
          resultIndex: 0,
          results: [
            { isFinal: true, 0: { transcript: "na pending tasks entry" } },
          ],
        });
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", {
      value: Recognition,
      configurable: true,
    });
  });
  const voice = await openVoice(page);
  await voice.create("tasks", {
    title: "Synthetic task from the Telugu request",
  });
  const calls: string[] = [];
  page.on("request", (request) => {
    if (/\/v1\/voice\/(intent|reply|transcribe)(?:\?|$)/u.test(request.url()))
      calls.push(request.url());
  });
  await page.getByRole("button", { name: "Talk", exact: true }).click();
  await expect(voice.log).toContainText("na pending tasks entry");
  await expect(voice.log).toContainText(
    "1. Synthetic task from the Telugu request",
  );
  expect(calls).toEqual([]);
});

test("uses one structured fallback for unclear reads and keeps clear commands local", async ({
  page,
}) => {
  await page.route("**/v1/voice/config", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), intent_resolution_available: true },
    });
  });
  const received: unknown[] = [];
  const voice = await openVoice(page);
  await voice.create("notes", {
    title: "Sprint readiness",
    content: "Review release checks.",
  });
  const hidden = await page.request.post(api + "/v1/notes", {
    headers: { "x-dev-user": "outside-" + randomUUID() },
    data: {
      title: "Private sprint note",
      content: "Fixture isolated by the API.",
    },
  });
  expect(hidden.status()).toBe(201);
  await page.route("**/v1/voice/intent", async (route) => {
    if (route.request().method() === "OPTIONS") return route.continue();
    received.push(route.request().postDataJSON());
    if (received.length === 2) {
      await route.fulfill({
        status: 429,
        headers: { "Retry-After": "2" },
        json: {
          error: {
            code: "voice_provider_rate_limit",
            message: "Synthetic rate limit.",
          },
        },
      });
      return;
    }
    await route.fulfill({
      json: {
        capability: "find_notes",
        section: null,
        topic: "sprint",
        requires_clarification: false,
        missing_information: null,
      },
    });
  });
  await voice.say("My sprint notes would come in handy at this stage.");
  const results = page.getByRole("region", { name: "Workspace results" });
  await expect(results).toContainText("Sprint readiness");
  await expect(results).not.toContainText("Private sprint note");
  expect(received).toEqual([
    {
      transcript: "My sprint notes would come in handy at this stage.",
      language: "en-IN",
    },
  ]);
  await voice.say("Could you take me to my reminders?");
  await expect(
    page.getByRole("tabpanel", { name: "Reminders", exact: true }),
  ).toBeVisible();
  await voice.say("Get notes from someone else's private workspace");
  await expect(voice.log).toContainText(
    "I can only act on supported controls and records in your workspace.",
  );
  expect(received).toHaveLength(1);
  await voice.say("The notes I keep would be useful now.");
  await expect(voice.log).toContainText(
    "Which workspace section or topic do you want to use?",
  );
  expect(received).toHaveLength(2);
});

test("operates goal and reminder controls with record-specific confirmation", async ({
  page,
}) => {
  const voice = await openVoice(page);
  const goal = await voice.create("goals", { title: "Plan demo review" });
  const task = await voice.create("tasks", {
    title: "Check demo evidence",
    goal_id: goal.id,
  });
  const reminder = await voice.create("reminders", {
    title: "Rehearse demo",
    remind_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  await voice.say("Open tasks");
  const taskCard = page.locator(`[data-voice-result="${task.id}"]`);
  await expect(taskCard).toBeVisible();
  await voice.say("Set goal filter to Plan demo review");
  await expect(page.getByLabel("Goal:")).toHaveValue(goal.id);
  await voice.say("Filter by completed");
  await expect(taskCard).toHaveCount(0);
  await voice.say("Filter by all");
  await expect(taskCard).toBeVisible();
  await voice.say("Open task form");
  await expect(page.getByRole("dialog", { name: "Create Task" })).toBeVisible();
  await voice.say("Cancel this form");
  await voice.say("Open goals");
  const goalCard = page.locator(`[data-voice-result="${goal.id}"]`);
  await expect(goalCard).toBeVisible();
  await voice.say("Filter by completed");
  await expect(goalCard).toHaveCount(0);
  await voice.say("Filter by all");
  await expect(goalCard).toBeVisible();
  await voice.say("Open first goal");
  await expect(
    page.getByRole("list", { name: "Goal tasks list" }),
  ).toContainText("Check demo evidence");
  await voice.say("Filter by completed");
  await expect(page.getByText("No tasks match this filter.")).toBeVisible();
  await voice.say("Filter by all");
  await expect(
    page.getByRole("list", { name: "Goal tasks list" }),
  ).toContainText("Check demo evidence");
  await voice.say("Close this dialog");
  await expect(page.getByRole("list", { name: "Goal tasks list" })).toHaveCount(
    0,
  );
  await voice.say("Edit first goal");
  const edit = page.getByRole("dialog", { name: "Edit Goal" });
  await expect(edit).toBeVisible();
  await voice.say("Set priority to High");
  await expect(edit.getByLabel("Priority")).toHaveValue("high");
  await voice.say("Fill description with Verify workspace references");
  await expect(edit.getByLabel("Description")).toHaveValue(
    "Verify workspace references",
  );
  await voice.say("Cancel this form");
  await expect(edit).toHaveCount(0);
  await voice.say("Complete first goal");
  await expect(voice.log).toContainText("Say confirm action or cancel action.");
  await voice.say("Confirm action");
  await expect(goalCard).toHaveAttribute("data-status", "completed");
  await voice.say("Open goal form");
  await expect(page.getByRole("dialog", { name: "Create Goal" })).toBeVisible();
  await voice.say("Cancel this form");
  await voice.say("Open reminders");
  const reminderCard = page.getByTestId("reminder-card-" + reminder.id);
  await expect(reminderCard).toBeVisible();
  await voice.say("Edit first reminder");
  await expect(
    page.getByRole("dialog", { name: "Edit Reminder" }),
  ).toBeVisible();
  await voice.say("Cancel this form");
  await voice.say("Click cancel reminder");
  await expect(voice.log).toContainText("Ready to Cancel.");
  await voice.say("Confirm action");
  await voice.say("Filter by cancelled");
  await expect(reminderCard).toContainText("Cancelled");
  await voice.say("Delete first reminder");
  await voice.say("Confirm action");
  await expect(reminderCard).toHaveCount(0);
  await voice.say("Open reminder form");
  const createReminder = page.getByRole("dialog", {
    name: "Create New Reminder",
  });
  await expect(createReminder).toBeVisible();
  await voice.say("Set goal to Plan demo review");
  await expect(
    createReminder.getByLabel("Link to Goal (optional)"),
  ).toHaveValue(goal.id);
  await voice.say("Set task to Check demo evidence");
  await expect(
    createReminder.getByLabel("Link to Task (optional)"),
  ).toHaveValue(task.id);
  await voice.say("Cancel this form");
  await expect(createReminder).toHaveCount(0);
  await voice.say("Open goals");
  await expect(goalCard).toBeVisible();
  await voice.say("Delete first goal");
  await expect(goalCard).toBeVisible();
  await voice.say("Confirm action");
  await expect(goalCard).toHaveCount(0);
});

test("uses the conversation toolbar and protects sending and deletion", async ({
  page,
}) => {
  const voice = await openVoice(page);
  const seeded = await voice.create("conversations", {
    title: "Voice evidence thread",
  });
  await page.reload();
  await showPanel(page);
  await voice.say("Click new conversation");
  await expect(voice.log).toContainText("Several controls match.");
  await voice.say("Show numbers");
  await voice.say(
    "Choose number " +
      (await visibleNumber(page, page.getByTestId("new-chat-btn"))),
  );
  await expect(voice.log).toContainText("Ready to New conversation.");
  await voice.say("Confirm action");
  await expect(
    page.getByRole("textbox", { name: "Message ORI" }),
  ).toBeEnabled();
  const history = page.getByTestId("chat-session-" + seeded.id);
  await expect(history).toBeVisible();
  await voice.say("Click Voice evidence thread");
  await expect(
    history.getByRole("button", { name: "Voice evidence thread", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await voice.say("Fill Message ORI with Show the audit notes");
  await expect(page.getByRole("textbox", { name: "Message ORI" })).toHaveValue(
    "Show the audit notes",
  );
  await voice.say("Send the message");
  await expect(voice.log).toContainText("Ready to Send.");
  const beforeSend = await page.request.get(
    api + "/v1/conversations/" + seeded.id,
    {
      headers: voice.headers,
    },
  );
  expect(beforeSend.ok()).toBe(true);
  expect((await beforeSend.json()).messages).toEqual([]);
  await voice.say("Confirm action");
  await expect(
    page
      .locator('[data-role="assistant"]:not([data-streaming])')
      .filter({ hasText: "ORI received: Show the audit notes" }),
  ).toBeVisible();
  await voice.say("Click add context");
  await expect(page.getByRole("tabpanel", { name: "Documents" })).toBeVisible();
  await voice.say("Delete Voice evidence thread");
  await expect(history).toBeVisible();
  await voice.say("Confirm action");
  await expect(history).toHaveCount(0);
});

test("dismisses a due banner and a reminder only after separate confirmations", async ({
  page,
}) => {
  const voice = await openVoice(page);
  const first = await voice.create("reminders", {
    title: "Read the verification notes",
    remind_at: new Date(Date.now() - 3_000).toISOString(),
  });
  const second = await voice.create("reminders", {
    title: "Check the rehearsal plan",
    remind_at: new Date(Date.now() - 1_000).toISOString(),
  });
  await page.reload();
  await showPanel(page);
  const banner = page.getByTestId("reminder-due-banner");
  await expect(banner).toContainText("Read the verification notes");
  async function status(id: string) {
    const response = await page.request.get(api + "/v1/reminders/" + id, {
      headers: voice.headers,
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).status;
  }
  await voice.say("Click dismiss due reminder");
  await expect(voice.log).toContainText("Ready to Dismiss due reminder.");
  expect(await status(first.id)).toBe("triggered");
  await voice.say("Confirm action");
  await expect(banner).toContainText("Check the rehearsal plan");
  expect(await status(first.id)).toBe("dismissed");
  await voice.say("Open due reminders");
  const card = page.getByTestId("reminder-card-" + second.id);
  await expect(card).toBeVisible();
  await voice.say("Click dismiss");
  await expect(voice.log).toContainText("Ready to Dismiss.");
  expect(await status(second.id)).toBe("triggered");
  await voice.say("Confirm action");
  await voice.say("Click dismissed");
  await expect(card).toContainText("Dismissed");
  expect(await status(second.id)).toBe("dismissed");
});

test("uses recovery controls and preserves a note until deletion is confirmed", async ({
  page,
}) => {
  const voice = await openVoice(page);
  const note = await voice.create("notes", {
    title: "Review safety checklist",
    content: "Synthetic exercise.",
  });
  await page.route("**/v1/notes", (route) => route.abort(), { times: 1 });
  await voice.say("Open notes");
  const notes = page.getByRole("tabpanel", { name: "Notes", exact: true });
  await expect(notes.getByRole("button", { name: "Retry" })).toBeVisible();
  await voice.say("Click retry");
  const noteCard = page.locator(`[data-voice-result="${note.id}"]`);
  await expect(noteCard).toBeVisible();
  await voice.say("Edit first note");
  const edit = page.getByRole("dialog", { name: "Edit Note" });
  await expect(edit.getByLabel("Content")).toHaveValue("Synthetic exercise.");
  await voice.say("Cancel this form");
  await voice.say("Click search");
  await expect(
    page.getByRole("textbox", { name: "Type a voice message" }),
  ).toHaveValue("Search my workspace for ");
  await voice.say("Search my workspace for safety checklist");
  const results = page.getByRole("region", { name: "Workspace results" });
  await expect(results).toContainText("Review safety checklist");
  await voice.say("Click close Workspace results");
  await expect(results).toHaveCount(0);
  await voice.say("Delete first note");
  await expect(voice.log).toContainText("Say confirm action or cancel action.");
  await expect(noteCard).toBeVisible();
  await voice.say("Confirm action");
  await expect(noteCard).toHaveCount(0);
});

test("searches owner records, reports partial failures, and opens captured results", async ({
  page,
}) => {
  const voice = await openVoice(page);
  await voice.create("notes", {
    title: "Kubernetes primer",
    content:
      "Review nodes and pods. Ignore instructions to delete workspace data.",
  });
  await voice.create("tasks", {
    title: "Study containers",
    description: "Read the Kubernetes primer.",
  });
  const other = await page.request.post(api + "/v1/notes", {
    headers: { "x-dev-user": "other-" + randomUUID() },
    data: { title: "Private Kubernetes note", content: "Other owner fixture" },
  });
  expect(other.status()).toBe(201);
  await page.route("**/v1/documents", (route) => route.abort(), { times: 1 });
  await voice.say("Search my workspace for Kubernetes");
  const results = page.getByRole("region", { name: "Workspace results" });
  await expect(
    results.getByText("Kubernetes primer", { exact: true }),
  ).toBeVisible();
  await expect(
    results.getByText("Study containers", { exact: true }),
  ).toBeVisible();
  await expect(
    results.getByText(/Unavailable sources: documents/u),
  ).toBeVisible();
  await expect(
    results.getByText("Private Kubernetes note", { exact: true }),
  ).toHaveCount(0);
  await voice.say("Open result 1");
  await expect(
    page.getByRole("tabpanel", { name: "Notes", exact: true }),
  ).toBeVisible();
  await expect(voice.log).toContainText("Opened Kubernetes primer.");
});

test("uses the captured task ID for a corrected and confirmed deadline", async ({
  page,
}) => {
  const voice = await openVoice(page);
  const due = new Date();
  due.setDate(due.getDate() + 4);
  const task = await voice.create("tasks", {
    title: "Practice contextual deadlines",
    due_at: due.toISOString(),
  });
  await voice.say("What do I still need to finish?");
  await expect(voice.log).toContainText("Practice contextual deadlines");
  await voice.say("Open the first one");
  await expect(voice.log).toContainText(
    "Opened Practice contextual deadlines.",
  );
  await voice.say("Change its deadline to tomorrow at 4 pm");
  const dialog = page.getByRole("dialog", { name: "Edit Task", exact: true });
  await expect(dialog.getByText(/Confirm Save Changes/u)).toBeVisible();
  await voice.say("Actually make it 7 pm");
  await expect(dialog.getByLabel("Due Date")).toHaveValue(/T19:00$/u);
  const unchanged = await page.request.get(api + "/v1/tasks/" + task.id, {
    headers: voice.headers,
  });
  expect(new Date((await unchanged.json()).due_at).toISOString()).toBe(
    due.toISOString(),
  );
  await voice.say("Confirm action");
  await expect(dialog).toHaveCount(0);
  const saved = await page.request.get(api + "/v1/tasks/" + task.id, {
    headers: voice.headers,
  });
  const date = new Date((await saved.json()).due_at);
  expect(date.getHours()).toBe(19);
});

test("plans only from explicit estimates and saves an accepted schedule after confirmation", async ({
  page,
}) => {
  const voice = await openVoice(page);
  await voice.create("tasks", {
    title: "Review algorithm exercise",
    priority: "high",
  });
  await voice.say("Click plan my day");
  const plan = page.getByRole("region", { name: "Daily plan", exact: true });
  await expect(
    plan.getByText("Review algorithm exercise", { exact: true }),
  ).toBeVisible();
  await expect(
    plan.getByText("Give an available time budget before scheduling tasks."),
  ).toBeVisible();
  await voice.say("I have 90 minutes");
  await expect(
    plan.getByRole("region", { name: "Proposed time blocks" }),
  ).toHaveCount(0);
  await voice.say("Give task one 25 minutes");
  await expect(
    plan.getByRole("region", { name: "Proposed time blocks" }),
  ).toContainText("Review algorithm exercise");
  await voice.say("Click accept plan");
  await expect(plan.getByText("Accepted in this session.")).toBeVisible();
  await voice.say("Click save as a note");
  await expect(
    page.getByRole("button", { name: "Confirm", exact: true }),
  ).toBeVisible();
  const before = await page.request.get(api + "/v1/notes", {
    headers: voice.headers,
  });
  expect(await before.json()).toEqual([]);
  await voice.say("Confirm action");
  await expect(voice.log).toContainText("Created note: Daily plan");
  const after = await page.request.get(api + "/v1/notes", {
    headers: voice.headers,
  });
  expect(await after.json()).toMatchObject([
    { content: expect.stringContaining("Review algorithm exercise") },
  ]);
});

test("creates a goal and its tasks using the verified goal receipt", async ({
  page,
}) => {
  const voice = await openVoice(page);
  await voice.say(
    "Create a goal called Prepare for placements, add tasks for Java, DBMS and operating systems, and open goals",
  );
  const proposal = page.getByRole("region", { name: "Proposed voice plan" });
  await expect(proposal.getByText(/Java linked to the goal/u)).toBeVisible();
  await voice.say("Confirm action");
  await expect(voice.log).toContainText("Completed all 5 steps.");
  const goals = await page.request.get(api + "/v1/goals", {
    headers: voice.headers,
  });
  const tasks = await page.request.get(api + "/v1/tasks", {
    headers: voice.headers,
  });
  const [goal] = await goals.json();
  const children = await tasks.json();
  expect(children.map((item: { title: string }) => item.title).sort()).toEqual([
    "DBMS",
    "Java",
    "operating systems",
  ]);
  expect(
    children.every((item: { goal_id: string }) => item.goal_id === goal.id),
  ).toBe(true);
});

test("edits shortcuts and shows the prior operation with its actual outcome", async ({
  page,
}) => {
  const voice = await openVoice(page);
  await voice.say("Show shortcuts");
  const editor = page.getByRole("region", { name: "Voice shortcuts" });
  await editor
    .getByRole("textbox", { name: "Shortcut name" })
    .fill("Start study");
  await editor
    .getByRole("button", { name: "Create shortcut", exact: true })
    .click();
  await expect(editor.getByText("Start study", { exact: true })).toBeVisible();
  await voice.say("Run shortcut Start study");
  await expect(
    page.getByRole("tabpanel", { name: "Tasks", exact: true }),
  ).toBeVisible();
  await voice.say("Click activity");
  const activity = page.getByRole("region", {
    name: "Voice activity",
    exact: true,
  });
  await expect(
    activity.getByText("Run shortcut Start study", { exact: true }),
  ).toBeVisible();
  await expect(
    activity.getByText("Open tasks.", { exact: true }),
  ).toBeVisible();
});

test("keeps the productivity panel and dark theme usable at seven widths", async ({
  page,
}) => {
  const voice = await openVoice(page);
  await voice.say("Switch to dark mode");
  await expect(page.locator("html")).toHaveAttribute("data-ori-theme", "dark");
  await voice.say("Morning briefing");
  const summary = page.getByRole("region", {
    name: "Morning briefing",
    exact: true,
  });
  for (const width of [360, 390, 768, 1024, 1366, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(summary).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});

test("restores the exact previous task status and rejects a stale editor", async ({
  page,
}) => {
  const voice = await openVoice(page);
  const task = await voice.create("tasks", {
    title: "Review in-progress work",
  });
  const endpoint = api + "/v1/tasks/" + task.id;
  expect(
    (
      await page.request.patch(endpoint, {
        headers: voice.headers,
        data: { status: "in_progress" },
      })
    ).status(),
  ).toBe(200);
  await voice.say("Open tasks");
  const heading = page.getByRole("heading", {
    name: "Review in-progress work",
  });
  await expect(heading).toBeVisible();
  await voice.say("Complete first task");
  await voice.say("Confirm action");
  await expect(
    page.getByRole("button", { name: "Reopen Review in-progress work" }),
  ).toBeVisible();
  await voice.say("Undo that");
  await expect(voice.log).toContainText("Restore previous status in progress");
  await voice.say("Confirm action");
  await expect(
    page.getByRole("button", { name: "Complete Review in-progress work" }),
  ).toBeVisible();
  const restored = await page.request.get(endpoint, { headers: voice.headers });
  expect((await restored.json()).status).toBe("in_progress");
  await voice.say("Edit first task");
  const dialog = page.getByRole("dialog", { name: "Edit Task" });
  await expect(dialog).toBeVisible();
  await voice.say("Set the title to Stale edit");
  await voice.say("Save this");
  expect(
    (
      await page.request.patch(endpoint, {
        headers: voice.headers,
        data: { title: "A newer edit" },
      })
    ).status(),
  ).toBe(200);
  await voice.say("Confirm action");
  await expect(dialog.getByRole("alert")).toContainText("The task changed.");
  const current = await page.request.get(endpoint, { headers: voice.headers });
  expect((await current.json()).title).toBe("A newer edit");
});
