import { afterEach, expect, it, vi } from "vitest";
import { detectLocalWake } from "./local-wake";

afterEach(() => vi.unstubAllGlobals());

it("requires on-device recognition and accepts only the configured phrase", async () => {
  let started = false;
  let stopped = false;
  class Recognition {
    static available = vi.fn().mockResolvedValue("available");
    processLocally = false;
    onresult?: (event: { results: { transcript: string }[][] }) => void;

    start() {
      expect(this.processLocally).toBe(true);
      started = true;
      queueMicrotask(() =>
        this.onresult?.({
          results: [[{ transcript: "Say hey Friday again" }]],
        }),
      );
      queueMicrotask(() =>
        this.onresult?.({ results: [[{ transcript: "Hey, Friday!" }]] }),
      );
    }
    abort() {
      stopped = true;
    }
  }
  vi.stubGlobal("SpeechRecognition", Recognition);
  const result = await detectLocalWake(
    "Hey Friday",
    "en-US",
    new AbortController().signal,
  );
  expect(result).toBe("matched");
  expect(Recognition.available).toHaveBeenCalledWith({
    langs: ["en-US"],
    processLocally: true,
  });
  expect(started && stopped).toBe(true);
});

it("does not start an engine lacking an installed local pack", async () => {
  const engine = vi.fn();
  vi.stubGlobal(
    "SpeechRecognition",
    Object.assign(engine, {
      available: vi.fn().mockResolvedValue("downloadable"),
    }),
  );
  expect(
    await detectLocalWake("Hey Friday", "en-US", new AbortController().signal),
  ).toBe("downloadable");
  expect(engine).not.toHaveBeenCalled();
});
