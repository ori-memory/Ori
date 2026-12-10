import { createParser } from "eventsource-parser";
import { expireIdentity } from "./auth";
import {
  ApiFailure,
  parseStreamEvent,
  streamHeaders,
  turnEventsUrl,
  type StreamEvent,
} from "./api";

function delay(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export async function readTurnStream(
  turnId: string,
  signal: AbortSignal,
  onEvent: (event: StreamEvent) => void,
  onReconnect: () => void,
): Promise<void> {
  const accepted = new Map<string, number>();
  let cursor: string | undefined;
  let sequence = 0;
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) {
      onReconnect();
      await delay(500 * 2 ** (attempt - 1), signal);
    }
    const connection = new AbortController();
    try {
      const response = await fetch(turnEventsUrl(turnId), {
        headers: await streamHeaders(cursor),
        signal: AbortSignal.any([
          signal,
          connection.signal,
          AbortSignal.timeout(120_000),
        ]),
        cache: "no-store",
      });
      if (response.status === 401) await expireIdentity();
      if (!response.ok)
        throw new ApiFailure(
          "Could not read this turn.",
          "stream_http",
          response.status,
        );
      if (
        !response.headers
          .get("Content-Type")
          ?.startsWith("text/event-stream") ||
        !response.body
      ) {
        throw new ApiFailure("Unexpected stream response.", "invalid_event", 0);
      }
      let terminal = false;
      const parser = createParser({
        maxBufferSize: 128_000,
        onError(error) {
          throw new ApiFailure(error.type, "invalid_event", 0);
        },
        onEvent(frame) {
          const event = parseStreamEvent(frame.data);
          if (
            event.turn_id !== turnId ||
            event.event_type !== frame.event ||
            event.event_id !== frame.id
          ) {
            throw new ApiFailure(
              "Event identifiers do not match.",
              "invalid_event",
              0,
            );
          }
          if (accepted.get(event.event_id) === event.sequence) return;
          if (
            terminal ||
            accepted.has(event.event_id) ||
            event.sequence !== sequence + 1
          ) {
            throw new ApiFailure(
              "Unexpected stream sequence.",
              "invalid_event",
              0,
            );
          }
          cursor = event.event_id;
          sequence = event.sequence;
          accepted.set(cursor, sequence);
          terminal =
            event.event_type === "turn.completed" ||
            event.event_type === "turn.failed";
          onEvent(event);
        },
      });
      const reader = response.body
        .pipeThrough(new TextDecoderStream())
        .getReader();
      try {
        while (!terminal) {
          const chunk = await reader.read();
          if (chunk.done) break;
          parser.feed(chunk.value);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
      if (terminal) return;
    } catch (error) {
      signal.throwIfAborted();
      if (
        error instanceof ApiFailure &&
        (error.code === "invalid_event" ||
          (error.status < 500 && ![408, 429].includes(error.status)))
      )
        throw error;
    } finally {
      connection.abort();
    }
  }
  throw new ApiFailure(
    "The response stream could not reconnect.",
    "stream_interrupted",
    0,
  );
}
