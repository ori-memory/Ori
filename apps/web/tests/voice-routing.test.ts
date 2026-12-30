import { afterEach, describe, expect, it, vi } from "vitest";
import cases from "../../../tests/evals/voice/routing-cases.json";
import { readVoiceCollection, routeVoiceTranscript } from "@/lib/voice/routing";

vi.mock("@/lib/auth", () => ({
  addIdentity: vi.fn(async (headers: Headers) => {
    headers.set("Authorization", "Bearer synthetic-session");
  }),
  expireIdentity: vi.fn(),
}));

const now = new Date(2029, 4, 5, 13, 0, 0);

afterEach(() => vi.unstubAllGlobals());

describe("ORI Voice routing corpus", () => {
  it.each(cases)("routes $prompt", ({ prompt, expect: expected }) => {
    expect(routeVoiceTranscript(prompt, now)).toMatchObject(expected);
  });

  it("measures route accuracy, tool selection, and routing latency", () => {
    expect(cases.length).toBeGreaterThanOrEqual(50);
    const observations = cases.map(({ prompt, expect: expected }) => {
      const start = performance.now();
      const route = routeVoiceTranscript(prompt, now);
      const duration = performance.now() - start;
      const expectedTool =
        expected.action ?? expected.view ?? expected.collection;
      const tool =
        "action" in route
          ? route.action
          : "view" in route
            ? route.view
            : "collection" in route
              ? route.collection
              : undefined;
      return {
        duration,
        route: route.kind,
        matched: route.kind === expected.kind,
        toolMatched: expectedTool === undefined ? null : tool === expectedTool,
        rejected:
          expected.kind === "unsupported" ? route.kind === "unsupported" : null,
      };
    });
    const count = observations.length;
    const durations = observations
      .map((sample) => sample.duration)
      .sort((left, right) => left - right);
    const modeCount = (kind: string) =>
      observations.filter((sample) => sample.route === kind).length;
    const assessedTools = observations.filter(
      (sample) => sample.toolMatched !== null,
    );
    const blocked = observations.filter((sample) => sample.rejected !== null);
    const report = {
      prompts: count,
      routeCorrect: observations.filter((sample) => sample.matched).length,
      toolsCorrect: assessedTools.filter((sample) => sample.toolMatched).length,
      toolsAssessed: assessedTools.length,
      unsupportedBlocked: blocked.filter((sample) => sample.rejected).length,
      unsupportedAssessed: blocked.length,
      local: modeCount("local") + modeCount("navigate"),
      directReads: modeCount("read"),
      confirmablePreviews: modeCount("preview"),
      reasoningEligible: modeCount("ai"),
      wouldAvoidReasoning: count - modeCount("empty") - modeCount("ai"),
      meanRouterMs:
        durations.reduce((total, duration) => total + duration, 0) / count,
      p95RouterMs: durations[Math.ceil(count * 0.95) - 1],
    };
    console.info("ORI Voice routing evaluation", JSON.stringify(report));
    expect(report.routeCorrect).toBe(count);
    expect(report.toolsCorrect).toBe(report.toolsAssessed);
    expect(report.unsupportedBlocked).toBe(report.unsupportedAssessed);
  });
});

describe("ORI Voice deterministic handling", () => {
  it("preserves case in preview fields and converts browser-local times", () => {
    expect(
      routeVoiceTranscript("Remind me to Call Mum tomorrow at 6 pm", now),
    ).toEqual({
      kind: "preview",
      action: "reminder",
      title: "Call Mum",
      when: new Date(2029, 4, 6, 18, 0, 0).toISOString(),
    });
    expect(
      routeVoiceTranscript(
        "Create a note called Draft with content NASA launch details.",
        now,
      ),
    ).toEqual({
      kind: "preview",
      action: "note",
      title: "Draft",
      content: "NASA launch details.",
    });
  });

  it("normalizes transcript whitespace and bounds fields before API calls", () => {
    expect(
      routeVoiceTranscript("\u0000\n Stop\t speaking \u007F", now),
    ).toMatchObject({ kind: "local", action: "stopSpeaking" });
    expect(
      routeVoiceTranscript(`Create a task called ${"a".repeat(201)}`, now),
    ).toMatchObject({ kind: "clarify" });
    expect(
      routeVoiceTranscript(`Find notes about ${"a".repeat(121)}`, now),
    ).toMatchObject({ kind: "clarify" });
    expect(routeVoiceTranscript("a".repeat(2001), now)).toMatchObject({
      kind: "clarify",
    });
  });
});

describe("ORI Voice direct workspace reads", () => {
  it("uses the existing signed-in tasks API and reads open tasks only", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json([
        {
          id: "t1",
          title: "Read Chapter 3",
          status: "pending",
          description: "Classroom",
        },
        {
          id: "t2",
          title: "Edit slides",
          status: "in_progress",
          description: null,
        },
        {
          id: "t3",
          title: "Submit quiz",
          status: "completed",
          description: null,
        },
      ]),
    );
    vi.stubGlobal("fetch", fetcher);
    const results = await readVoiceCollection({
      kind: "read",
      collection: "tasks",
      filter: "open",
    });
    expect(results.total).toBe(2);
    expect(results.items.map(({ id }) => id)).toEqual(["t1", "t2"]);
    expect(results.summary).toContain("Read Chapter 3");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringMatching(/\/v1\/tasks$/u),
      expect.objectContaining({ headers: expect.any(Headers) }),
    );
    const init = fetcher.mock.calls[0][1] as RequestInit;
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer synthetic-session",
    );
    expect(init.method).toBeUndefined();
  });

  it("filters today's reminders in the browser timezone and exposes a count", async () => {
    const earlier = new Date(2029, 4, 5, 12).toISOString();
    const later = new Date(2029, 4, 6, 11).toISOString();
    const fetcher = vi.fn().mockResolvedValue(
      Response.json([
        {
          id: "r1",
          title: "Take a walk",
          status: "pending",
          remind_at: earlier,
        },
        { id: "r2", title: "Send files", status: "pending", remind_at: later },
      ]),
    );
    vi.stubGlobal("fetch", fetcher);
    await expect(
      readVoiceCollection(
        {
          kind: "read",
          collection: "reminders",
          filter: "today",
          countOnly: true,
        },
        undefined,
        now,
      ),
    ).resolves.toEqual({
      total: 1,
      items: [],
      summary: "Found 1 reminders due today.",
    });
  });

  it("searches own note content without returning the body to the spoken result", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json([
        { id: "n1", title: "Ideas", content: "A change in the project budget" },
        { id: "n2", title: "Meeting", content: "Start at six" },
      ]),
    );
    vi.stubGlobal("fetch", fetcher);
    const results = await readVoiceCollection({
      kind: "read",
      collection: "notes",
      query: "BUDGET",
    });
    expect(results.total).toBe(1);
    expect(results.items[0]).toMatchObject({ id: "n1", label: "Ideas" });
    expect(JSON.stringify(results)).not.toContain("project budget");
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringMatching(/\/v1\/notes$/u),
      expect.anything(),
    );
  });

  it("reports API failures without converting them into invented results, and retries via a new call", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: "forbidden", message: "Access denied" } },
          { status: 403 },
        ),
      )
      .mockRejectedValueOnce(new TypeError("Network unavailable"))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal("fetch", fetcher);
    const route = { kind: "read", collection: "documents" } as const;
    await expect(readVoiceCollection(route)).rejects.toMatchObject({
      status: 403,
      code: "forbidden",
    });
    await expect(readVoiceCollection(route)).rejects.toMatchObject({
      status: 0,
      code: "network_error",
    });
    await expect(readVoiceCollection(route)).resolves.toEqual({
      total: 0,
      items: [],
      summary: "No documents.",
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("connects cancellation to the active workspace API request", async () => {
    const fetcher = vi.fn(
      (_url, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason),
            { once: true },
          );
        }),
    );
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    const result = readVoiceCollection(
      { kind: "read", collection: "goals" },
      controller.signal,
    );
    await Promise.resolve();
    controller.abort();
    await expect(result).rejects.toMatchObject({ code: "request_cancelled" });
  });
});
