import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { routeVoiceTranscript } from "@/lib/voice/routing";
import { translateCommand } from "@/lib/voice/locale";
import { parseWorkspaceCommand } from "@/lib/voice/workspace-capabilities";
import { buildWorkspacePlan } from "@/lib/voice/workspace-plan";

type Label = { intent: string; target?: string | number | boolean };
type Case = Label & { id: string; group: string; command: string };
type ProductivityMatch = (text: string) => Label | undefined;

const extensions = import.meta.glob<{
  matchProductivityIntent: ProductivityMatch;
}>("../src/lib/voice/productivity-intent.ts");
const now = new Date(2030, 1, 4, 10);

function classify(input: string, productivity?: ProductivityMatch): Label {
  const text = translateCommand(input)?.text ?? input;
  const route = routeVoiceTranscript(text, now);
  const plan = buildWorkspacePlan(text, now);
  if (plan) return { intent: "error" in plan ? "multiInvalid" : "multi" };
  const matched = productivity?.(text);
  if (matched) return matched;
  const command = parseWorkspaceCommand(text);
  if (command && command.id !== "activate")
    return {
      intent: command.id,
      target:
        command.id === "set"
          ? command.field.toLowerCase()
          : command.id === "numbers"
            ? command.show
            : command.id === "select"
              ? command.number
              : undefined,
    };
  switch (route.kind) {
    case "preview":
      return { intent: route.kind, target: route.action };
    case "navigate":
      return { intent: route.kind, target: route.view };
    case "read":
      return { intent: route.kind, target: route.filter };
    default:
      return { intent: route.kind };
  }
}

it.skipIf(!process.env.ORI_VOICE_EVAL)(
  "scores the frozen productivity requests without a model",
  async () => {
    const corpora = {
      productivity: ["productivity-cases.json", 250],
      completion: ["completion-cases.json", 300],
      holdout: ["completion-holdout.json", 40],
      generalization: ["generalization-cases.json", 200],
      finalHoldout: ["generalization-holdout.json", 100],
      conversation: ["conversation-holdout.json", 100],
    } as const;
    const requested = process.env.ORI_VOICE_CORPUS ?? "productivity";
    if (!Object.hasOwn(corpora, requested))
      throw new Error("Unknown voice evaluation corpus");
    const [file, minimum] = corpora[requested as keyof typeof corpora];
    const corpus = readFileSync(
      new URL("../../../tests/evals/voice/" + file, import.meta.url),
      "utf-8",
    );
    const cases = JSON.parse(corpus) as Case[];
    const loader = Object.values(extensions)[0];
    const match = loader ? (await loader()).matchProductivityIntent : undefined;
    expect(cases.length).toBeGreaterThanOrEqual(minimum);
    expect(new Set(cases.map(({ command }) => command)).size).toBe(
      cases.length,
    );

    const record = cases.map((row) => {
      if (row.intent === "scenario") return { ...row, deferred: true };
      const started = performance.now();
      const actual = classify(row.command, match);
      const latency = performance.now() - started;
      return {
        ...row,
        actual,
        latency,
        intentCorrect: actual.intent === row.intent,
        exact:
          actual.intent === row.intent &&
          (row.target === undefined || row.target === actual.target),
      };
    });
    const scored = record.flatMap((row) =>
      "actual" in row && row.actual && row.latency !== undefined
        ? [{ ...row, latency: row.latency, actual: row.actual }]
        : [],
    );
    const latencies = scored
      .map(({ latency }) => latency)
      .sort((a, b) => a - b);
    const parameterCases = scored.filter((row) => row.target !== undefined);
    const result = {
      corpusSha256: createHash("sha256").update(corpus).digest("hex"),
      requests: cases.length,
      scored: scored.length,
      deferred: record.length - scored.length,
      intentCorrect: scored.filter(({ intentCorrect }) => intentCorrect).length,
      exact: scored.filter(({ exact }) => exact).length,
      parameterCases: parameterCases.length,
      parameterCorrect: parameterCases.filter(({ exact }) => exact).length,
      routesWithoutAi: scored.filter(({ actual }) => actual.intent !== "ai")
        .length,
      meanMs:
        latencies.reduce((sum, value) => sum + value, 0) / latencies.length,
      p95Ms: latencies[Math.ceil(0.95 * latencies.length) - 1],
      record,
    };
    writeFileSync(process.env.ORI_VOICE_EVAL!, JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ ...result, record: undefined }));
  },
);
