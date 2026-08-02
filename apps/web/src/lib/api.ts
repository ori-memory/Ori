import type { components } from "@/generated/api";

export type ConversationSummary = components["schemas"]["ConversationSummary"];
export type ConversationDetail = components["schemas"]["ConversationDetail"];
export type TurnResponse = components["schemas"]["TurnResponse"];
export type StreamEvent = components["schemas"]["StreamEventEnvelope"];
type ErrorEnvelope = components["schemas"]["ErrorEnvelope"];

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
const DEV_SUBJECT = "local-user";

export class ApiFailure extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  headers.set("X-Dev-User", DEV_SUBJECT);
  if (init?.body) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_URL}${path}`, { ...init, headers });
  const body: unknown = await response.json();
  if (!response.ok) {
    const error = body as ErrorEnvelope;
    throw new ApiFailure(
      error.error.message,
      error.error.code,
      response.status,
    );
  }
  return body as T;
}

export function listConversations(): Promise<ConversationSummary[]> {
  return requestJson("/v1/conversations");
}

export function createConversation(): Promise<ConversationSummary> {
  return requestJson("/v1/conversations", {
    method: "POST",
    body: JSON.stringify({ title: "New conversation" }),
  });
}

export function getConversation(
  conversationId: string,
): Promise<ConversationDetail> {
  return requestJson(`/v1/conversations/${conversationId}`);
}

export function createTurn(
  conversationId: string,
  content: string,
): Promise<TurnResponse> {
  return requestJson(`/v1/conversations/${conversationId}/turns`, {
    method: "POST",
    headers: { "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({ content }),
  });
}

export function turnEventsUrl(turnId: string): string {
  return `${API_URL}/v1/turns/${turnId}/events`;
}

export function parseStreamEvent(data: string): StreamEvent {
  const value: unknown = JSON.parse(data);
  if (
    typeof value !== "object" ||
    value === null ||
    !("schema_version" in value) ||
    value.schema_version !== 1 ||
    !("event_type" in value) ||
    ![
      "turn.started",
      "assistant.delta",
      "turn.completed",
      "turn.failed",
    ].includes(String(value.event_type))
  ) {
    throw new ApiFailure(
      "The event stream returned an unknown contract.",
      "invalid_event",
      0,
    );
  }
  return value as StreamEvent;
}
