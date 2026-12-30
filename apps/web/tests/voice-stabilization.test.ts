import { expect, it } from "vitest";
import original from "../../../tests/evals/voice/routing-cases.json";
import multilingual from "../../../tests/evals/voice/multilingual-cases.json";
import cases from "../../../tests/evals/voice/stabilization-cases.json";
import { continueVoiceTurn } from "@/lib/voice/dialogue";
import type { VoicePreview } from "@/lib/voice/api";
import { routeVoiceTranscript, type VoiceRoute } from "@/lib/voice/routing";

function routeLabel(route: VoiceRoute) {
  if (route.kind === "read") {
    return [route.kind, route.collection, route.filter]
      .filter(Boolean)
      .join(":");
  }
  if (route.kind === "navigate") return `navigate:${route.view}`;
  if (route.kind === "detail") return `detail:${route.collection}`;
  if ("action" in route) return `${route.kind}:${route.action}`;
  return route.kind;
}

it("measures the frozen stabilization corpus independently of the existing fixtures", () => {
  const normalize = (prompt: string) =>
    prompt
      .trim()
      .toLowerCase()
      .replace(/[.!?]+$/u, "");
  const previous = new Set(
    [...original, ...multilingual].map(({ prompt }) => normalize(prompt)),
  );
  expect(cases.length).toBeGreaterThanOrEqual(100);
  expect(new Set(cases.map(({ prompt }) => normalize(prompt))).size).toBe(
    cases.length,
  );
  expect(cases.filter(({ prompt }) => previous.has(normalize(prompt)))).toEqual(
    [],
  );

  const now = new Date(2029, 4, 5, 13);
  const results = cases.map(({ group, prompt, expected }) => {
    const routed = routeVoiceTranscript(prompt, now);
    const pending = {
      kind: prompt === "Change it to 11 AM" ? "reminder" : "task",
      title: "Synthetic appointment",
      when: new Date(2029, 4, 6, 18).toISOString(),
    } as VoicePreview;
    const actual =
      group === "corrections"
        ? continueVoiceTurn(
            prompt,
            routed,
            null,
            pending,
            { kind: "read", collection: "tasks" },
            now,
            ["fixture-task-first", "fixture-task-second"],
          ).route
        : routed;
    return { group, prompt, expected, actual: routeLabel(actual) };
  });
  const groups = Object.fromEntries(
    [...new Set(cases.map(({ group }) => group))].map((group) => {
      const rows = results.filter((row) => row.group === group);
      return [
        group,
        {
          correct: rows.filter((row) => row.actual === row.expected).length,
          total: rows.length,
        },
      ];
    }),
  );
  const misses = results.filter((row) => row.actual !== row.expected);
  console.info(
    "ORI Voice stabilization corpus",
    JSON.stringify({
      correct: results.length - misses.length,
      total: results.length,
      groups,
      misses,
    }),
  );
  if (process.env.ORI_VOICE_EVAL_OBSERVE !== "1") expect(misses).toEqual([]);
});
