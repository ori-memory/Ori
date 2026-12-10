import { afterEach, describe, expect, it, vi } from "vitest";
import fixture from "../../../packages/contracts/fixtures/turn-success.json";
import { parseStreamEvent } from "@/lib/api";
import { readTurnStream } from "@/lib/turn-stream";

const events = fixture.stream_events;
const turn = events[0].turn_id;
function frame(event: (typeof events)[number]) {
  return `id: ${event.event_id}\nevent: ${event.event_type}\ndata: ${JSON.stringify(event)}\n\n`;
}
function response(body: string) {
  return new Response(body, {
    headers: { "Content-Type": "text/event-stream" },
  });
}
afterEach(() => vi.unstubAllGlobals());

describe("persisted turn stream", () => {
  it("resumes with the last accepted ID and ignores replayed deltas", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response(events.slice(0, 2).map(frame).join("")))
      .mockResolvedValueOnce(response(events.slice(1).map(frame).join("")));
    vi.stubGlobal("fetch", fetch);
    const received: string[] = [];
    const reconnect = vi.fn();
    await readTurnStream(
      turn,
      new AbortController().signal,
      (event) => received.push(event.event_id),
      reconnect,
    );
    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[1][1].headers.get("Last-Event-ID")).toBe(
      events[1].event_id,
    );
    expect(received).toEqual(events.map((event) => event.event_id));
  });

  it.each([
    "broken json",
    JSON.stringify({ ...events[1], schema_version: 2 }),
    JSON.stringify({ ...events[1], sequence: -1 }),
    JSON.stringify({ ...events[1], occurred_at: "today" }),
    JSON.stringify({ ...events[1], event_id: "bad" }),
    JSON.stringify({ ...events[1], payload: {} }),
    JSON.stringify({ ...events.at(-1), payload: { text: "done" } }),
  ])("rejects malformed envelopes", (input) => {
    expect(() => parseStreamEvent(input)).toThrow();
  });

  it("rejects an event from another turn before displaying it", async () => {
    vi.stubGlobal("fetch", async () => response(frame(events[0])));
    const received = vi.fn();
    await expect(
      readTurnStream(
        crypto.randomUUID(),
        new AbortController().signal,
        received,
        vi.fn(),
      ),
    ).rejects.toMatchObject({ code: "invalid_event" });
    expect(received).not.toHaveBeenCalled();
  });
});
