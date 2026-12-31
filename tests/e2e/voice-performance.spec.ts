import { expect, test } from "@playwright/test";
import { installVoiceCoverage, recordVoiceCoverage } from "./voice-coverage";

type SpeechFixture = { starts: number; hold: boolean; cancelledAt: number };

function timings(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    samples: sorted.length,
    meanMs: round(
      sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
    ),
    medianMs: round(sorted[Math.ceil(sorted.length / 2) - 1]),
    p95Ms: round(sorted[Math.ceil(sorted.length * 0.95) - 1]),
  };
}

test("measures the enabled voice panel under repeat, CPU, and network load", async ({
  page,
  context,
}, info) => {
  test.skip(
    process.env.ORI_E2E_VOICE_PERF !== "1" ||
      process.env.NEXT_PUBLIC_VOICE_ENABLED !== "true" ||
      info.project.name !== "chromium",
    "Opt-in Chromium benchmark against an enabled server",
  );
  test.setTimeout(180_000);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("Network.enable");
  await page.goto("/");
  const launcher = page.getByRole("button", { name: "Ori Voice" });
  const panel = page.locator("#ori-voice-panel");
  const settings = panel.getByRole("button", { name: "Settings", exact: true });
  const input = panel.getByRole("textbox", { name: "Type a voice message" });
  const send = panel.getByRole("button", { name: "Send voice message" });
  const messages = panel.locator('[role="log"] [data-role="assistant"]');

  async function open() {
    const start = performance.now();
    await launcher.click();
    await input.waitFor({ state: "visible" });
    const elapsed = performance.now() - start;
    await settings.click();
    await panel.getByLabel("Speak responses").uncheck();
    await settings.click();
    return elapsed;
  }

  async function turn(prompt: string, response: RegExp) {
    // Clear the previous messages so repeated inputs cannot satisfy the waiter early.
    await panel.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(messages).toHaveCount(0);
    await input.fill(prompt);
    const start = performance.now();
    await send.click();
    await expect(messages.last()).toContainText(response, { timeout: 15_000 });
    return performance.now() - start;
  }

  const coldStartupMs = await open();
  await cdp.send("HeapProfiler.collectGarbage");
  const firstHeap = await cdp.send("Runtime.getHeapUsage");
  const firstTasks = await cdp.send("Performance.getMetrics");
  const sustained = [];
  // Keep the transcript throughout the 30-turn run and observe its bounded buffer.
  for (let index = 0; index < 30; index++) {
    const marker = `Voice benchmark term ${index}`;
    await input.fill(`Find tasks about ${marker}`);
    const start = performance.now();
    await send.click();
    const answer = panel
      .locator('[data-role="user"]')
      .filter({ hasText: marker })
      .locator("xpath=following-sibling::p[1]");
    await expect(answer).toContainText("No tasks matching your search", {
      timeout: 15_000,
    });
    sustained.push(performance.now() - start);
  }
  const transcriptLines = await panel.locator("[data-role]").count();
  expect(transcriptLines).toBeLessThanOrEqual(30);
  await cdp.send("HeapProfiler.collectGarbage");
  const finalHeap = await cdp.send("Runtime.getHeapUsage");
  const finalTasks = await cdp.send("Performance.getMetrics");
  const taskDuration = (data: typeof finalTasks) =>
    data.metrics.find((metric) => metric.name === "TaskDuration")?.value ?? 0;

  const profiles = [];
  for (const [name, rate, latency] of [
    ["normal", 1, 0],
    ["cpu4x", 4, 0],
    ["cpu6x", 6, 0],
    ["slow-network", 1, 400],
  ] as const) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency,
      downloadThroughput: latency ? 50_000 : -1,
      uploadThroughput: latency ? 30_000 : -1,
    });
    const startup = [];
    const response = [];
    for (let index = 0; index < 5; index++) {
      await panel.getByRole("button", { name: "End", exact: true }).click();
      startup.push(await open());
      response.push(
        await turn(
          "Show my pending tasks",
          /(?:Found \d+|No) (?:open )?tasks/iu,
        ),
      );
    }
    profiles.push({
      name,
      panelStartup: timings(startup),
      workspaceResponse: timings(response),
    });
  }

  await cdp.send("Network.emulateNetworkConditions", {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await input.fill("Show my pending tasks");
  const offlineStart = performance.now();
  await send.click();
  // The development build may also expose a Next error indicator. Scope to the panel.
  await expect(panel.getByRole("alert")).toContainText(
    /network|connect|request/iu,
  );
  const offlineFailureMs = performance.now() - offlineStart;
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  const recoveryMs = await turn(
    "Show my pending tasks",
    /(?:Found \d+|No) (?:open )?tasks/iu,
  );
  const bundle = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .filter(
        (entry): entry is PerformanceResourceTiming =>
          entry instanceof PerformanceResourceTiming &&
          entry.name.includes("/_next/static/") &&
          new URL(entry.name).pathname.endsWith(".js"),
      )
      .reduce((total, entry) => total + entry.transferSize, 0),
  );
  console.info(
    "ORI Voice Chromium performance",
    JSON.stringify({
      coldStartupMs,
      profiles,
      sustained: timings(sustained),
      offlineFailureMs,
      recoveryMs,
      transcriptLines,
      heapBeforeBytes: firstHeap.usedSize,
      heapAfterBytes: finalHeap.usedSize,
      heapDeltaBytes: finalHeap.usedSize - firstHeap.usedSize,
      chromiumMainThreadTaskMs:
        (taskDuration(finalTasks) - taskDuration(firstTasks)) * 1000,
      observedNextScriptTransferBytes: bundle,
    }),
  );
});

test("measures simulated recognition and playback, and bounds hands-free capture", async ({
  page,
}, info) => {
  test.skip(
    process.env.ORI_E2E_VOICE_DIAGNOSTICS !== "1" ||
      process.env.ORI_E2E_PRODUCTION_BUILD === "1" ||
      process.env.NEXT_PUBLIC_VOICE_ENABLED !== "true" ||
      info.project.name !== "chromium",
    "Opt-in development speech diagnostic fixture",
  );
  test.setTimeout(90_000);
  await installVoiceCoverage(page);
  await page.addInitScript(() => {
    const fixture: SpeechFixture = { starts: 0, hold: false, cancelledAt: 0 };
    Object.assign(window, { oriSpeechFixture: fixture });
    class Recognition {
      onstart?: () => void;
      onspeechstart?: () => void;
      onspeechend?: () => void;
      onend?: () => void;
      onresult?: (event: {
        resultIndex: number;
        results: { 0: { transcript: string }; isFinal: boolean }[];
      }) => void;
      timer?: ReturnType<typeof setTimeout>;
      start() {
        const count = ++fixture.starts;
        this.onstart?.();
        this.onspeechstart?.();
        this.onspeechend?.();
        this.timer = setTimeout(() => {
          this.onresult?.({
            resultIndex: 0,
            results: [
              {
                0: { transcript: `Give study tip number ${count}` },
                isFinal: true,
              },
            ],
          });
          this.onend?.();
        }, 25);
      }
      abort() {
        clearTimeout(this.timer);
      }
      // The browser can deliver its final result after stop() was requested.
      stop() {}
    }
    const events = new EventTarget();
    let onset: ReturnType<typeof setTimeout>;
    let ending: ReturnType<typeof setTimeout>;
    const synthesizer = Object.assign(events, {
      getVoices: () => [],
      speak(utterance: SpeechSynthesisUtterance) {
        onset = setTimeout(
          () => utterance.onstart?.(new Event("start") as SpeechSynthesisEvent),
          15,
        );
        if (!fixture.hold)
          ending = setTimeout(
            () => utterance.onend?.(new Event("end") as SpeechSynthesisEvent),
            35,
          );
      },
      cancel() {
        clearTimeout(onset);
        clearTimeout(ending);
        fixture.cancelledAt = performance.now();
      },
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: synthesizer,
      configurable: true,
    });
    Object.defineProperty(window, "SpeechRecognition", {
      value: Recognition,
      configurable: true,
    });
  });
  await page.route("**/v1/voice/config", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        reply_available: true,
        continuous_enabled: true,
      },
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
      headers,
      contentType: "text/event-stream",
      body: 'event: delta\ndata: "Try recalling three facts."\n\nevent: completed\ndata: null\n\n',
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Ori Voice" }).click();
  const panel = page.locator("#ori-voice-panel");
  const settings = panel.getByRole("button", { name: "Settings", exact: true });
  const talk = panel.getByRole("button", { name: "Talk", exact: true });
  await settings.click();
  await page
    .getByRole("textbox", { name: "Type a voice message" })
    .fill("Click development diagnostics");
  await page.getByRole("button", { name: "Send voice message" }).click();
  await expect(page.getByLabel("Development diagnostics")).toBeChecked();
  // Start the timed utterances from a clean simulated history and meter.
  await page
    .getByRole("textbox", { name: "Type a voice message" })
    .fill("Clear transcript");
  await page.getByRole("button", { name: "Send voice message" }).click();
  await settings.click();
  const diagnostic = panel.getByRole("region", {
    name: "Development voice diagnostics",
  });
  const trace =
    /Speech end to transcript (\d+) ms\s*Routing (\d+) ms and processing (\d+) ms\s*First AI delta (\d+) ms\s*Playback startup (\d+) ms and total (\d+) ms/u;
  const backendTrace =
    /AI response started \+\d+ ms and finished \+\d+ ms with duration (\d+) ms/u;
  const roundTrip = /Speech end to playback end (\d+) ms/u;
  const stages = [
    "syntheticRecognition",
    "routing",
    "processing",
    "scriptedFirstDelta",
    "syntheticPlaybackStart",
    "total",
    "scriptedBackend",
    "syntheticVoiceRoundTrip",
  ];
  const samples = stages.map(() => [] as number[]);
  for (let index = 1; index <= 5; index++) {
    await talk.click();
    await expect(diagnostic).toContainText(
      `final Give study tip number ${index}`,
    );
    await expect(diagnostic).toContainText(trace);
    const diagnosticText = await diagnostic.innerText();
    const match = trace.exec(diagnosticText);
    const backend = backendTrace.exec(diagnosticText);
    const voice = roundTrip.exec(diagnosticText);
    if (!match || !backend || !voice)
      throw new Error("Missing completed diagnostics");
    [...match.slice(1), backend[1], voice[1]].forEach((value, position) =>
      samples[position].push(Number(value)),
    );
  }

  const state = () =>
    page.evaluate(
      () =>
        (window as unknown as { oriSpeechFixture: SpeechFixture })
          .oriSpeechFixture,
    );
  await settings.click();
  await page.getByLabel("Hands-free after a Talk press").check();
  await settings.click();
  await talk.click();
  await expect.poll(async () => (await state()).starts).toBe(11);
  await expect(panel.getByText("Hands-free session active")).toHaveCount(0);
  const handsFreeTurns = (await state()).starts - 5;
  expect(handsFreeTurns).toBe(6);

  await page.evaluate(() => {
    (
      window as unknown as { oriSpeechFixture: SpeechFixture }
    ).oriSpeechFixture.hold = true;
  });
  await talk.click();
  await expect(panel.getByRole("status")).toHaveText("Speaking");
  const start = await page.evaluate(() => performance.now());
  await panel.getByRole("button", { name: "Stop hands-free" }).click();
  await expect(panel.getByRole("status")).toHaveText("Stopped");
  const final = await state();
  expect(final.cancelledAt).toBeGreaterThanOrEqual(start);
  expect(final.starts).toBe(12);
  console.info(
    "ORI Voice simulated speech diagnostics",
    JSON.stringify({
      ...Object.fromEntries(
        stages.map((name, index) => [name, timings(samples[index])]),
      ),
      manualInterruptionMs: final.cancelledAt - start,
      handsFreeTurns,
    }),
  );
  await recordVoiceCoverage(page, info);
});
