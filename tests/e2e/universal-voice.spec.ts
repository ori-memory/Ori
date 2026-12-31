import { expect, test, type Page } from "@playwright/test";
import {
  installVoiceCoverage,
  recordVoiceCoverage,
  visibleNumber,
} from "./voice-coverage";

test.skip(
  process.env.NEXT_PUBLIC_VOICE_ENABLED !== "true",
  "Start web and API with voice enabled",
);

async function say(page: Page, text: string) {
  const composer = page.getByRole("textbox", { name: "Type a voice message" });
  await composer.fill(text);
  await page.getByRole("button", { name: "Send voice message" }).click();
}

test.afterEach(({ page }, info) => recordVoiceCoverage(page, info));

test.beforeEach(async ({ page }) => {
  await installVoiceCoverage(page);
  const owner = "voice-e2e-" + crypto.randomUUID();
  await page.route(/\/v1\//u, async (route) => {
    if (route.request().url().endsWith("/v1/voice/reply")) return route.abort();
    return route.continue({
      headers: { ...route.request().headers(), "x-dev-user": owner },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Ori Voice", exact: true }).click();
  await page.getByRole("textbox", { name: "Type a voice message" }).waitFor();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("checkbox", { name: "Speak responses" }).uncheck();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
});

test("previews and confirms a registered multi-step plan", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/confirm"))
      writes.push(request.url());
  });
  const title = "Plan task " + Date.now();
  await say(
    page,
    "Create a task called " +
      title +
      " tomorrow at 6 pm, create a reminder 30 minutes before, and open my tasks",
  );
  const preview = page.getByRole("region", { name: "Proposed voice plan" });
  await expect(preview).toBeVisible();
  await expect(preview.getByRole("listitem")).toHaveCount(3);
  expect(writes).toHaveLength(0);
  await say(page, "Confirm action");
  await expect(page.getByText(/Completed all 3 steps/u)).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "Tasks", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  expect(writes).toHaveLength(2);
});

test("keeps voice commands available in the mobile navigation dialog", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await say(page, "Open sidebar");
  const navigation = page.getByRole("dialog", { name: "Workspace navigation" });
  await expect(
    navigation.getByRole("textbox", { name: "Type a voice message" }),
  ).toBeVisible();
  await say(page, "Open the second tab");
  await expect(navigation).toHaveCount(0);
  await expect(page.getByRole("tabpanel", { name: "Documents" })).toBeVisible();
});

test("keeps all six redesigned sections within the viewport", async ({
  page,
}) => {
  const sections = [
    "Conversations",
    "Documents",
    "Notes",
    "Tasks",
    "Goals",
    "Reminders",
  ];
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    for (const section of sections) {
      await say(page, "Open " + section.toLowerCase());
      await expect(
        page.getByRole("tabpanel", { name: section, exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }
});

test("navigates workspace history and numbers only approved visible controls", async ({
  page,
}) => {
  await say(page, "Open tasks");
  await expect(
    page.getByRole("tab", { name: "Tasks", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await say(page, "Open notes");
  await say(page, "Go back");
  await expect(
    page.getByRole("tab", { name: "Tasks", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await say(page, "Go forward");
  await expect(
    page.getByRole("tab", { name: "Notes", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await say(page, "Show numbers");
  await expect(page.locator("[data-voice-number]").first()).toBeVisible();
  const tab = page.getByRole("tab", { name: "Documents", exact: true });
  const number = await visibleNumber(page, tab);
  await say(page, "Choose number " + number);
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await say(page, "Hide numbers");
  await expect(page.locator("[data-voice-number]")).toHaveCount(0);
});

test("operates numbered settings and named fields while hidden controls stay unavailable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1080 });
  await say(page, "Show numbers");
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  const number = await visibleNumber(page, settings);
  await say(page, "Press number " + number + " for me");
  const language = page.locator('[data-voice-control="voice.language"]');
  await expect(language).toBeVisible();
  await say(page, "Set language to English (US)");
  await expect(language).toHaveValue("en-US");
  await say(page, "Set playback speed to 1.2");
  await expect(page.locator('[data-voice-control="voice.rate"]')).toHaveValue(
    "1.2",
  );
  await say(page, "Set playback pitch to 0.9");
  await expect(page.locator('[data-voice-control="voice.pitch"]')).toHaveValue(
    "0.9",
  );
  const speaks = page.getByRole("checkbox", { name: "Speak responses" });
  await say(page, "Pick option " + (await visibleNumber(page, speaks)));
  await expect(speaks).toBeChecked();
  await say(page, "Click speak responses");
  await expect(speaks).not.toBeChecked();
  await say(page, "Click settings");
  await expect(language).toHaveCount(0);
  await say(page, "Set playback speed to 0.8");
  await expect(page.getByRole("log")).toContainText(
    "Name one available field.",
  );
  await say(page, "Click settings");
  await expect(page.locator('[data-voice-control="voice.rate"]')).toHaveValue(
    "1.2",
  );
});

test("fills a modal, keeps dictation literal and writes only after confirmation", async ({
  page,
}) => {
  const title = "Voice test " + Date.now();
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && /\/v1\/notes$/u.test(request.url()))
      requests.push(request.url());
  });
  await say(page, "Open notes");
  await say(page, "Open note form");
  const dialog = page.getByRole("dialog", { name: "Create Note" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("textbox", { name: "Type a voice message" }),
  ).toBeVisible();
  await say(page, "Fill the title with " + title);
  await expect(dialog.getByLabel("Title")).toHaveValue(title);
  await say(page, "Dictate into content");
  await say(page, "Delete all tasks");
  await expect(dialog.getByLabel("Content")).toHaveValue("Delete all tasks");
  await say(page, "Finish dictation");
  await say(page, "Save this");
  await expect(
    dialog.getByText("Confirm Create Note or cancel the action."),
  ).toBeVisible();
  expect(requests).toHaveLength(0);
  await say(page, "Cancel action");
  expect(requests).toHaveLength(0);
  await say(page, "Save this");
  await dialog.getByLabel("Title").fill(title + " edited");
  await say(page, "Confirm action");
  await expect(
    dialog.getByText("That action changed or expired. Select it again."),
  ).toBeVisible();
  expect(requests).toHaveLength(0);
  await dialog.getByLabel("Title").fill(title);
  await say(page, "Save this");
  await say(page, "Confirm action");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  expect(requests).toHaveLength(1);
});

test("confirms record mutations and reverses an eligible completion", async ({
  page,
}) => {
  const title = "Toggle voice " + Date.now();
  await say(page, "Create a task called " + title);
  await expect(
    page.getByRole("button", { name: "Confirm", exact: true }),
  ).toBeVisible();
  await say(page, "Confirm action");
  await expect(page.getByRole("log")).toContainText("Created task:");
  await say(page, "Open tasks");
  const record = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  const complete = record.getByRole("button", { name: "Complete " + title });
  await expect(complete).toBeVisible();
  await say(page, "Complete first task");
  await expect(complete).toBeVisible();
  await say(page, "Confirm action");
  const reopen = record.getByRole("button", { name: "Reopen " + title });
  await expect(reopen).toBeVisible();
  await say(page, "Undo my last action");
  await expect(reopen).toBeVisible();
  await say(page, "Confirm action");
  await expect(complete).toBeVisible();
  await say(page, "Delete this");
  await expect(record).toBeVisible();
  await say(page, "Confirm action");
  await expect(record).toHaveCount(0);
});
