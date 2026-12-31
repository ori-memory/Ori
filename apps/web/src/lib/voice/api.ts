import type { components, paths } from "@/generated/api";
import { createParser } from "eventsource-parser";
import { ApiFailure, apiUrl, requestJson, streamHeaders } from "@/lib/api";
import { expireIdentity } from "@/lib/auth";

export type VoiceConfig = components["schemas"]["VoiceConfigResponse"];
export type VoiceReply = components["schemas"]["VoiceReplyRequest"];
export type VoicePreview = components["schemas"]["VoiceActionPreview"];
export type SavedVoiceShortcut = components["schemas"]["VoiceShortcutResponse"];
export type VoiceIntentRequest = components["schemas"]["VoiceIntentRequest"];
export type VoiceIntentResolution =
  components["schemas"]["VoiceIntentResolution"];
type VoiceShortcutInput = components["schemas"]["VoiceShortcutInput"];
type VoiceAction =
  paths["/v1/voice/actions"]["post"]["requestBody"]["content"]["application/json"];

async function streamReply(
  data: VoiceReply,
  signal: AbortSignal,
  update: (text: string) => void,
) {
  const headers = await streamHeaders();
  headers.set("Content-Type", "application/json");
  const response = await fetch(apiUrl("/v1/voice/reply"), {
    method: "POST",
    headers,
    body: JSON.stringify(data),
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  if (response.status === 401) await expireIdentity();
  if (!response.ok) {
    throw new ApiFailure(
      "Voice could not start a reply. Please retry.",
      "voice_http",
      response.status,
    );
  }
  const invalid = () =>
    new ApiFailure(
      "The voice reply ended unexpectedly. Try again.",
      "voice_stream_invalid",
      0,
    );
  if (
    !response.headers.get("Content-Type")?.startsWith("text/event-stream") ||
    !response.body
  )
    throw invalid();
  let text = "";
  let complete = false;
  const parser = createParser({
    maxBufferSize: 16_000,
    onError() {
      throw invalid();
    },
    onEvent(frame) {
      if (complete) throw invalid();
      let value: unknown;
      try {
        value = JSON.parse(frame.data);
      } catch {
        throw invalid();
      }
      if (
        frame.event === "delta" &&
        typeof value === "string" &&
        text.length + value.length <= 4_000
      ) {
        text += value;
        if (!signal.aborted) update(text);
      } else if (frame.event === "completed" && value === null) {
        complete = true;
      } else if (
        frame.event === "failed" &&
        value &&
        typeof value === "object" &&
        "message" in value &&
        "status" in value &&
        "code" in value &&
        typeof value.message === "string" &&
        typeof value.status === "number" &&
        typeof value.code === "string"
      ) {
        throw new ApiFailure(value.message, value.code, value.status);
      } else throw invalid();
    },
  });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  try {
    while (!complete) {
      const result = await reader.read();
      if (result.done) break;
      parser.feed(decoder.decode(result.value, { stream: true }));
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  if (!complete || !text.trim()) throw invalid();
  return { text: text.trim() };
}

export const voiceApi = {
  resolveIntent: (data: VoiceIntentRequest, signal: AbortSignal) =>
    requestJson<VoiceIntentResolution>("/v1/voice/intent", {
      method: "POST",
      body: JSON.stringify(data),
      signal,
    }),
  shortcuts: (signal?: AbortSignal) =>
    requestJson<SavedVoiceShortcut[]>("/v1/voice/shortcuts", { signal }),
  createShortcut: (data: VoiceShortcutInput) =>
    requestJson<SavedVoiceShortcut>("/v1/voice/shortcuts", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateShortcut: (
    id: string,
    data: components["schemas"]["VoiceShortcutUpdate"],
  ) =>
    requestJson<SavedVoiceShortcut>(`/v1/voice/shortcuts/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteShortcut: (id: string, revision: string) =>
    requestJson<void>(
      `/v1/voice/shortcuts/${id}?revision=${encodeURIComponent(revision)}`,
      { method: "DELETE" },
    ),
  config: (signal?: AbortSignal) =>
    requestJson<VoiceConfig>("/v1/voice/config", { signal }),
  transcribe: (
    audio: Blob,
    language: VoiceConfig["default_language"],
    signal: AbortSignal,
  ) =>
    requestJson<components["schemas"]["VoiceTranscriptResponse"]>(
      `/v1/voice/transcribe?language=${encodeURIComponent(language)}`,
      {
        method: "POST",
        body: audio,
        headers: { "Content-Type": "audio/wav" },
        signal,
      },
    ),
  reply: streamReply,
  preview: (data: VoiceAction, key: string, signal: AbortSignal) =>
    requestJson<VoicePreview>("/v1/voice/actions", {
      method: "POST",
      body: JSON.stringify(data),
      headers: { "Idempotency-Key": key },
      signal,
    }),
  confirm: (id: string, signal: AbortSignal) =>
    requestJson<components["schemas"]["VoiceActionResult"]>(
      `/v1/voice/actions/${id}/confirm`,
      {
        method: "POST",
        signal,
      },
    ),
  cancel: (id: string, signal?: AbortSignal) =>
    requestJson<void>(`/v1/voice/actions/${id}`, { method: "DELETE", signal }),
};
