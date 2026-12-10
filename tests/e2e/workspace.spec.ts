import { expect, test } from "@playwright/test";

test("creates private productivity records and reloads each workspace", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const records = [
    {
      tab: "Goals",
      entity: "Goal",
      title: `Browser goal ${suffix}`,
      endpoint: "goals",
    },
    {
      tab: "Tasks",
      entity: "Task",
      title: `Browser task ${suffix}`,
      endpoint: "tasks",
    },
    {
      tab: "Notes",
      entity: "Note",
      title: `Browser note ${suffix}`,
      endpoint: "notes",
    },
  ];
  await page.goto("/");
  for (const item of records) {
    await page.getByRole("tab", { name: item.tab }).click();
    await page
      .getByRole("button", { name: `Create new ${item.entity.toLowerCase()}` })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Title *").fill(item.title);
    if (item.entity === "Note")
      await dialog.getByLabel("Content *").fill("Synthetic browser note");
    await dialog.getByRole("button", { name: `Create ${item.entity}` }).click();
    await expect(page.getByText(item.title, { exact: true })).toBeVisible();
  }
  const reminder = `Browser reminder ${suffix}`;
  await page.getByRole("tab", { name: "Reminders" }).click();
  await page.getByTestId("new-reminder-btn").click();
  await page.getByTestId("create-reminder-title-input").fill(reminder);
  await page.getByTestId("create-reminder-time-input").fill("2099-01-01T12:00");
  await page.getByTestId("submit-create-reminder").click();
  await expect(page.getByText(reminder, { exact: true })).toBeVisible();
  await page.reload();
  for (const item of [
    ...records,
    { tab: "Reminders", title: reminder, endpoint: "reminders" },
  ]) {
    await page.getByRole("tab", { name: item.tab }).click();
    await expect(page.getByText(item.title, { exact: true })).toBeVisible();
    const response = await request.get(
      `http://127.0.0.1:43101/v1/${item.endpoint}`,
      {
        headers: { "X-Dev-User": `other-${suffix}` },
      },
    );
    expect(response.ok()).toBe(true);
    expect(await response.json()).toEqual([]);
  }
});

for (const width of [375, 768, 1024, 1440]) {
  test(`navigates with the keyboard at ${width}px without horizontal overflow`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 860 });
    await page.goto("/");
    const menu = page.getByRole("button", { name: "Open navigation" });
    if (width <= 880) await menu.click();
    const chat = page.getByRole("tab", { name: "Conversations" });
    await chat.focus();
    await page.keyboard.press("ArrowDown");
    await expect(
      page.getByRole("region", { name: "Document library" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}
