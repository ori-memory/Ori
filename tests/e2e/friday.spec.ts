import { chromium, expect, test, type Page } from "@playwright/test";

async function enableFridayFixture(page: Page, files = false) {
  await page.route("**/v1/friday/config", async (route) => {
    await route.fulfill({
      response: await route.fetch(),
      json: {
        enabled: true,
        name: "Friday",
        live_available: true,
        desktop_available: false,
        browser_available: false,
        screen_sharing_available: false,
        file_operations_available: files,
        memory_available: false,
        wake_word: null,
      },
    });
  });
}

test("Friday keeps its launcher hidden at the safe default", async ({
  page,
}) => {
  const config = page.waitForResponse("**/v1/friday/config");
  await page.goto("/");
  expect(await (await config).json()).toMatchObject({ enabled: false });
  await expect(
    page.getByRole("button", { name: "Friday", exact: true }),
  ).toHaveCount(0);
});

test("Friday keeps observed execution progress when the user stops", async ({
  page,
}) => {
  await enableFridayFixture(page);
  const approval = "00000000-0000-4000-8000-000000000052";
  const messages: Array<{ kind: string }> = [];
  await page.routeWebSocket("**/v1/friday/live", (socket) => {
    socket.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      messages.push(message);
      if (message.kind === "start")
        socket.send(JSON.stringify({ kind: "ready" }));
      if (message.kind === "text")
        socket.send(
          JSON.stringify({
            kind: "proposal",
            approval_id: approval,
            tool: "computer_plan",
            summary: "Read project notes.",
          }),
        );
      if (message.kind === "decision")
        socket.send(
          JSON.stringify({
            kind: "activity",
            approval_id: approval,
            label: "Step 1 · file read",
            status: "started",
          }),
        );
      if (message.kind === "stop")
        socket.send(
          JSON.stringify({
            kind: "stopped",
            value: "Stopped. 0 confirmed actions completed.",
          }),
        );
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Friday", exact: true }).click();
  const panel = page.getByRole("region", { name: "Friday", exact: true });
  await panel.getByRole("button", { name: "Use local commands" }).click();
  await panel
    .getByRole("textbox", { name: "Message Friday" })
    .fill("Read my notes");
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await panel.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(panel.getByText("started", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Stop everything" }).click();
  await expect(
    panel.getByText("Stopped. 0 confirmed actions completed."),
  ).toBeVisible();
  await expect(panel.getByText("Step 1 · file read")).toBeVisible();
  await expect(panel.getByText("started", { exact: true })).toBeVisible();
  expect(messages.map(({ kind }) => kind)).toEqual([
    "start",
    "text",
    "decision",
    "stop",
  ]);
});

test("Friday keeps queued research visible during a new conversation and cancels it explicitly", async ({
  page,
}) => {
  const id = "00000000-0000-4000-8000-000000000061";
  let queued = false;
  let cancelled = false;
  const job = () => ({
    id,
    title: "Kubernetes references",
    status: cancelled ? "cancelled" : "queued",
    progress: cancelled ? "Cancelled" : "Awaiting the Ori worker",
    created_at: "2026-01-01T12:00:00Z",
    updated_at: "2026-01-01T12:00:00Z",
    filename: null,
  });
  await page.route("**/v1/friday/config", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        name: "Friday",
        live_available: true,
        desktop_available: false,
        browser_available: false,
        screen_sharing_available: false,
        file_operations_available: true,
        memory_available: false,
        wake_word: null,
        background_available: true,
      },
    }),
  );
  await page.route("**/v1/friday/jobs", (route) =>
    route.fulfill({ json: queued ? [job()] : [] }),
  );
  await page.route(`**/v1/friday/jobs/${id}/cancel`, (route) => {
    expect(route.request().method()).toBe("POST");
    cancelled = true;
    return route.fulfill({ json: job() });
  });
  await page.routeWebSocket("**/v1/friday/live", (socket) =>
    socket.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (message.kind === "start")
        socket.send(JSON.stringify({ kind: "ready" }));
      if (message.kind === "text" && !queued)
        socket.send(
          JSON.stringify({
            kind: "proposal",
            tool: "background_research",
            approval_id: id,
            summary: "Research the approved Kubernetes page.",
          }),
        );
      else if (message.kind === "text") {
        socket.send(
          JSON.stringify({
            kind: "output_text",
            value: "The research is still queued.",
          }),
        );
        socket.send(JSON.stringify({ kind: "turn_complete" }));
      }
      if (message.kind === "decision" && message.approve) {
        queued = true;
        socket.send(
          JSON.stringify({
            kind: "outcome",
            approval_id: id,
            status: "queued",
            record_id: id,
          }),
        );
      }
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Friday", exact: true }).click();
  const panel = page.getByRole("region", { name: "Friday", exact: true });
  await panel.getByRole("button", { name: "Start Gemini Live" }).click();
  const composer = panel.getByRole("textbox", { name: "Message Friday" });
  const send = panel.getByRole("button", { name: "Send", exact: true });
  await composer.fill("Research in the background");
  await send.click();
  await expect(
    panel.getByRole("article", { name: "Friday action review" }),
  ).toBeInViewport();
  await panel.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(panel.getByText("Awaiting the Ori worker")).toBeVisible();
  await composer.fill("What is the status?");
  await send.click();
  await expect(panel.getByText("The research is still queued.")).toBeVisible();
  await panel
    .getByRole("button", { name: "Cancel Kubernetes references" })
    .click();
  await expect(
    panel.getByText("Cancelled", { exact: true }).last(),
  ).toBeVisible();
});

test("an approved Friday proposal hands off to the real Ori Voice command workflow", async ({
  page,
}) => {
  test.skip(
    process.env.NEXT_PUBLIC_VOICE_ENABLED !== "true",
    "Requires the Ori Voice launcher",
  );
  const approval = "00000000-0000-4000-8000-000000000051";
  const command = "Show my open tasks";
  const clientMessages: unknown[] = [];
  const legacyProviderCalls: string[] = [];
  await enableFridayFixture(page);
  await page.route("**/v1/voice/config", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        reply_available: true,
        intent_resolution_available: true,
        transcription_available: true,
      },
    });
  });
  await page.route(
    /\/v1\/voice\/(reply|intent|transcribe)(?:\?|$)/u,
    async (route) => {
      legacyProviderCalls.push(route.request().url());
      await route.abort();
    },
  );
  await page.routeWebSocket("**/v1/friday/live", (socket) => {
    socket.onMessage((raw) => {
      const frame = JSON.parse(String(raw));
      clientMessages.push(frame);
      if (frame.kind === "start")
        socket.send(JSON.stringify({ kind: "ready", value: "" }));
      if (frame.kind === "text")
        socket.send(
          JSON.stringify({
            kind: "proposal",
            approval_id: approval,
            tool: "workspace_command",
            summary: "Review this command in Ori Voice.",
            command,
            url: null,
            file: null,
          }),
        );
      if (frame.kind === "decision")
        socket.send(
          JSON.stringify({
            kind: "outcome",
            approval_id: approval,
            status: "review_requested",
            record_id: null,
          }),
        );
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Friday", exact: true }).click();
  const fridayPanel = page.getByRole("region", { name: "Friday", exact: true });
  await fridayPanel.getByRole("button", { name: "Start Gemini Live" }).click();
  await fridayPanel
    .getByRole("textbox", { name: "Message Friday" })
    .fill("Show my work");
  await fridayPanel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    fridayPanel.getByRole("article", { name: "Friday action review" }),
  ).toContainText(command);
  await expect(page.getByRole("region", { name: "Ori Voice" })).toHaveCount(0);
  await fridayPanel
    .getByRole("button", { name: "Approve", exact: true })
    .click();
  expect(clientMessages).toContainEqual({
    kind: "decision",
    approval_id: approval,
    approve: true,
  });
  await fridayPanel
    .getByRole("button", { name: "Review in Ori Voice" })
    .click();
  const oriPanel = page.getByRole("region", { name: "Ori Voice" });
  await expect(
    oriPanel.getByRole("textbox", { name: "Type a voice message" }),
  ).toHaveValue(command);
  const actualRead = page.waitForResponse(/\/v1\/tasks(?:\?|$)/u);
  await oriPanel.getByRole("button", { name: "Send voice message" }).click();
  expect((await actualRead).ok()).toBe(true);
  await expect(
    oriPanel.getByRole("button", { name: "Record and send audio to Groq" }),
  ).toHaveCount(0);
  expect(legacyProviderCalls).toEqual([]);
  await oriPanel.getByRole("button", { name: "End", exact: true }).click();
  await expect(
    fridayPanel.getByRole("button", { name: "End session" }),
  ).toBeVisible();
});

test("streams microphone PCM only after permission and sends files only after preview", async ({
  baseURL,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Uses Chromium's simulated input device",
  );
  const browser = await chromium.launch({
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  try {
    const page = await browser.newPage({ baseURL });
    await enableFridayFixture(page, true);
    const frames: {
      kind: string;
      data?: string;
      name?: string;
      text?: string;
    }[] = [];
    await page.routeWebSocket("**/v1/friday/live", (socket) => {
      socket.onMessage((raw) => {
        const frame = JSON.parse(String(raw));
        frames.push(frame);
        if (frame.kind === "start")
          socket.send(JSON.stringify({ kind: "ready", value: "" }));
      });
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Friday", exact: true }).click();
    const panel = page.getByRole("region", { name: "Friday", exact: true });
    await panel.getByRole("button", { name: "Start Gemini Live" }).click();
    const mic = panel.getByRole("button", { name: "Start microphone" });
    await expect(mic).toBeEnabled();
    expect(frames.map((frame) => frame.kind)).toEqual(["start"]);

    await mic.click();
    await expect
      .poll(
        () => frames.find((frame) => frame.kind === "audio")?.data?.length ?? 0,
      )
      .toBeGreaterThan(4);
    await panel.getByRole("button", { name: "Stop microphone" }).click();
    await expect.poll(() => frames.at(-1)?.kind).toBe("audio_end");
    await expect(mic).toBeEnabled();

    await panel.getByLabel("Choose a text file").setInputFiles({
      name: "synthetic.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic file preview"),
    });
    const share = panel.getByRole("button", { name: "Send file to Gemini" });
    await expect(share).toBeEnabled();
    expect(frames.some((frame) => frame.kind === "file")).toBe(false);
    await share.click();
    await expect
      .poll(() => frames.at(-1))
      .toEqual({
        kind: "file",
        name: "synthetic.txt",
        text: "Synthetic file preview",
      });
  } finally {
    await browser.close();
  }
});
