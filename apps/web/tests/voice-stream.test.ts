import { afterEach, expect, it, vi } from "vitest";
import { voiceApi, type VoiceReply } from "@/lib/voice/api";

vi.mock("@/lib/auth", () => ({
  addIdentity: vi.fn(),
  expireIdentity: vi.fn(),
}));
afterEach(() => vi.unstubAllGlobals());
const request: VoiceReply = {
  message: "Hello",
  language: "en-IN",
  share_context: false,
};

function response(frames: string) {
  return new Response(frames, {
    headers: { "Content-Type": "text/event-stream" },
  });
}

it("renders deltas in order and commits only a completed voice reply", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        response(
          'event: delta\ndata: "Hi"\n\nevent: delta\ndata: " there"\n\nevent: completed\ndata: null\n\n',
        ),
      ),
  );
  const update = vi.fn();
  const result = await voiceApi.reply(
    request,
    new AbortController().signal,
    update,
  );
  expect(update.mock.calls).toEqual([["Hi"], ["Hi there"]]);
  expect(result.text).toBe("Hi there");
});

it("rejects a partial stream instead of treating it as a complete response", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(response('event: delta\ndata: "Partial"\n\n')),
  );
  await expect(
    voiceApi.reply(request, new AbortController().signal, vi.fn()),
  ).rejects.toMatchObject({ code: "voice_stream_invalid" });
});

it("maps malformed JSON to a safe retryable stream failure", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(response("event: delta\ndata: {invalid\n\n")),
  );
  await expect(
    voiceApi.reply(request, new AbortController().signal, vi.fn()),
  ).rejects.toMatchObject({ code: "voice_stream_invalid" });
});
