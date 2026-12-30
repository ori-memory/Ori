import { describe, expect, it } from "vitest";
import fixture from "../../../tests/evals/voice/multilingual-cases.json";
import { VoiceActivityGate } from "@/lib/voice/activity";
import type { VoicePreview } from "@/lib/voice/api";
import { continueVoiceTurn } from "@/lib/voice/dialogue";
import { inferAdviceLocale } from "@/lib/voice/locale";
import {
  chooseVoice,
  earlyAdviceSentence,
  spokenAdvice,
  spokenSentences,
} from "@/lib/voice/playback";
import { routeVoiceTranscript, type ActionDraft } from "@/lib/voice/routing";
import { parseVoiceWhen } from "@/lib/voice/schedule";

const now = new Date(2029, 4, 5, 13);
const tomorrow = new Date(2029, 4, 6, 18).toISOString();

it("selects the requested conversational path and collects the task deadline", () => {
  expect(routeVoiceTranscript("Hi Ori, what can you do?", now)).toMatchObject({
    kind: "local",
    action: "help",
  });
  expect(
    routeVoiceTranscript("What tasks do I have pending?", now),
  ).toMatchObject({ kind: "read", collection: "tasks", filter: "open" });
  expect(
    routeVoiceTranscript(
      "Create a task to prepare for my Zeta SRE interview.",
      now,
    ),
  ).toMatchObject({
    kind: "clarify",
    draft: { need: "when", title: "prepare for my Zeta SRE interview" },
  });
  expect(
    inferAdviceLocale("Mujhe kal interview ki preparation karni hai."),
  ).toBe("hi-IN");
  expect(
    inferAdviceLocale(
      "Naku tomorrow interview undi, preparation ki help cheyyi.",
    ),
  ).toBe("te-IN");
});

it("starts only stable early coaching and suppresses unverified action acknowledgements", () => {
  expect(
    earlyAdviceSentence("Start by reviewing the role.", "en-IN"),
  ).toBeUndefined();
  expect(
    earlyAdviceSentence("Start by reviewing the role. Then rehearse.", "en-IN"),
  ).toBe("Start by reviewing the role.");
  expect(
    earlyAdviceSentence("I've created your task. Check the schedule.", "en-IN"),
  ).toBeUndefined();
  expect(
    spokenAdvice(
      "Done. I have scheduled your task. Practice one concise answer.",
      "en-IN",
    ),
  ).toEqual(["Practice one concise answer."]);
});
const task = {
  id: "fixture-preview",
  kind: "task",
  title: "Complete my machine learning assignment",
  when: tomorrow,
} as VoicePreview;

function turn(
  text: string,
  draft: ActionDraft | null = null,
  pending: VoicePreview | null = null,
) {
  return continueVoiceTurn(
    text,
    routeVoiceTranscript(text, now),
    draft,
    pending,
    null,
    now,
  );
}

describe("authored multilingual text routes", () => {
  it.each(fixture)(
    "routes $language / $prompt",
    ({ prompt, expect: expected }) => {
      expect(routeVoiceTranscript(prompt, now)).toMatchObject(expected);
    },
  );

  it("reports text accuracy, selected tool, and routes that avoid reasoning", () => {
    const samples = fixture.map(({ language, prompt, expect: expected }) => {
      const start = performance.now();
      const route = routeVoiceTranscript(prompt, now);
      const ms = performance.now() - start;
      const expectedTool =
        expected.action ?? expected.collection ?? expected.view;
      const tool =
        "action" in route
          ? route.action
          : "collection" in route
            ? route.collection
            : "view" in route
              ? route.view
              : undefined;
      return {
        language,
        kind: route.kind,
        correct: route.kind === expected.kind,
        expectedTool,
        tool,
        ms,
      };
    });
    const tools = samples.filter((entry) => entry.expectedTool !== undefined);
    const sorted = samples.map((entry) => entry.ms).sort((a, b) => a - b);
    const percentile = (p: number) => sorted[Math.ceil(p * sorted.length) - 1];
    const breakdown = Object.fromEntries(
      [...new Set(samples.map((entry) => entry.language))].map((language) => {
        const group = samples.filter((entry) => entry.language === language);
        return [
          language,
          {
            correct: group.filter((entry) => entry.correct).length,
            total: group.length,
          },
        ];
      }),
    );
    console.info(
      "ORI Voice multilingual text evaluation",
      JSON.stringify({
        breakdown,
        routeCorrect: samples.filter((entry) => entry.correct).length,
        toolsCorrect: tools.filter((entry) => entry.tool === entry.expectedTool)
          .length,
        toolsAssessed: tools.length,
        avoidedReasoning: samples.filter(
          (entry) => !["ai", "empty"].includes(entry.kind),
        ).length,
        meanMs: sorted.reduce((sum, ms) => sum + ms, 0) / sorted.length,
        medianMs: percentile(0.5),
        p95Ms: percentile(0.95),
      }),
    );
    expect(fixture).toHaveLength(120);
    expect(Object.values(breakdown).map((entry) => entry.total)).toEqual([
      20, 20, 20, 20, 20, 20,
    ]);
  });
});

describe("session-local follow-up", () => {
  it("collects the task title and due date, then requires an invalidation before correction", () => {
    const start = turn("Create a task").route;
    expect(start).toMatchObject({
      kind: "clarify",
      draft: { need: "title", action: "task" },
    });
    if (start.kind !== "clarify") throw new Error("Expected title question");
    const title = turn(task.title, start.draft).route;
    expect(title).toMatchObject({
      kind: "clarify",
      draft: { need: "when", title: task.title },
    });
    if (title.kind !== "clarify") throw new Error("Expected due date question");
    expect(turn("Later", title.draft).route).toMatchObject({
      kind: "clarify",
      draft: title.draft,
    });
    expect(turn("Tomorrow evening", title.draft).route).toEqual({
      kind: "preview",
      action: "task",
      title: task.title,
      when: tomorrow,
    });
    expect(turn("When is it due?", null, task).route).toMatchObject({
      kind: "clarify",
    });
    expect(turn("Actually, make it Friday at 6 PM.", null, task)).toEqual({
      invalidate: true,
      route: {
        kind: "preview",
        action: "task",
        title: task.title,
        when: new Date(2029, 4, 11, 18).toISOString(),
      },
    });
    expect(turn("Cancel", title.draft).route).toMatchObject({
      kind: "local",
      action: "cancel",
    });
    expect(turn("Open goals", title.draft).route).toMatchObject({
      kind: "navigate",
      view: "goals",
    });
  });

  it("preserves longer dictated note content and resolves references to the last read", () => {
    const content = "Check the sample tray.\nKeep the blue vial cold. "
      .repeat(25)
      .trim();
    expect(
      turn(content, { action: "note", title: "Lab handover", need: "content" })
        .route,
    ).toEqual({
      kind: "preview",
      action: "note",
      title: "Lab handover",
      content,
    });
    const read = { kind: "read", collection: "tasks", filter: "open" } as const;
    expect(
      continueVoiceTurn(
        "How many?",
        { kind: "ai", text: "How many?" },
        null,
        null,
        read,
        now,
      ).route,
    ).toEqual({ ...read, countOnly: true });
  });

  it("keeps explicit offsets and rejects ambiguous or past times", () => {
    expect(parseVoiceWhen("2029-05-07T09:00:00+05:30", now)).toBe(
      "2029-05-07T03:30:00.000Z",
    );
    expect(parseVoiceWhen("kal subah ९ baje", now)).toBe(
      new Date(2029, 4, 6, 9).toISOString(),
    );
    expect(parseVoiceWhen("రేపు ఉదయం ౯ కి", now)).toBe(
      new Date(2029, 4, 6, 9).toISOString(),
    );
    expect(parseVoiceWhen("today at 6 am", now)).toBeUndefined();
    expect(parseVoiceWhen("tomorrow", now)).toBeUndefined();
    expect(parseVoiceWhen("2029-02-30T10:00:00Z", now)).toBeUndefined();
  });
});

describe("synthetic audio and speech preferences", () => {
  it("requires sustained voice-band energy after calibration", () => {
    const gate = new VoiceActivityGate();
    const quiet = new Float32Array(512);
    const hum = Float32Array.from(quiet, () => 0.08);
    const pulse = Float32Array.from(
      quiet,
      (_, index) => Math.sin(index / 4) * 0.08,
    );
    expect(gate.sample(quiet, 0).detected).toBe(false);
    expect(gate.sample(hum, 360).detected).toBe(false);
    expect(gate.sample(pulse, 500).detected).toBe(false);
    expect(gate.sample(quiet, 570).detected).toBe(false);
    expect(gate.sample(pulse, 600).detected).toBe(false);
    expect(gate.sample(pulse, 779).detected).toBe(false);
    expect(gate.sample(pulse, 780).detected).toBe(true);
  });

  it("cleans Markdown, speaks a short excerpt, and prefers a matching local voice", () => {
    const voices = [
      { lang: "en-US", voiceURI: "en", localService: true },
      { lang: "hi-IN", voiceURI: "hi-remote", localService: false },
      { lang: "hi-IN", voiceURI: "hi-local", localService: true },
    ] as SpeechSynthesisVoice[];
    expect(chooseVoice(voices, "hi-IN")?.voiceURI).toBe("hi-local");
    expect(chooseVoice(voices, "te-IN")).toBeUndefined();
    expect(
      spokenSentences(
        "**Done.** Read the [note](https://example.org). Call at six. Do not speak this.",
        "en-IN",
      ),
    ).toEqual(["Done.", "Read the note.", "Call at six."]);
  });

  it("keeps internal record identifiers and code fences out of speech", () => {
    expect(
      spokenSentences(
        "A note was saved.\n```sql\nSELECT internal_id\n```\n3fa85f64-5717-4562-b3fc-2c963f66afa6 https://example.org/internal",
        "en-IN",
      ),
    ).toEqual(["A note was saved."]);
  });
});
