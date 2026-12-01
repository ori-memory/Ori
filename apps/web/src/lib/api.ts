import type { components } from "@/generated/api";

export type ConversationSummary = components["schemas"]["ConversationSummary"];
export type ConversationDetail = components["schemas"]["ConversationDetail"];
export type TurnResponse = components["schemas"]["TurnResponse"];
export type StreamEvent = components["schemas"]["StreamEventEnvelope"];
export type DocumentSummary = components["schemas"]["DocumentSummary"];
export type CitationResponse = components["schemas"]["CitationResponse"];
export type DocumentChunkResponse =
  components["schemas"]["DocumentChunkResponse"];
export type GoalResponse = components["schemas"]["GoalResponse"];
export type GoalCreateRequest = components["schemas"]["GoalCreateRequest"];
export type GoalUpdateRequest = components["schemas"]["GoalUpdateRequest"];
export type TaskResponse = components["schemas"]["TaskResponse"];
export type TaskCreateRequest = components["schemas"]["TaskCreateRequest"];
export type TaskUpdateRequest = components["schemas"]["TaskUpdateRequest"];
export type NoteResponse = components["schemas"]["NoteResponse"];
export type NoteCreateRequest = components["schemas"]["NoteCreateRequest"];
export type NoteUpdateRequest = components["schemas"]["NoteUpdateRequest"];
export type ReminderResponse = components["schemas"]["ReminderResponse"];
export type ReminderCreateRequest =
  components["schemas"]["ReminderCreateRequest"];
export type ReminderUpdateRequest =
  components["schemas"]["ReminderUpdateRequest"];
type ErrorEnvelope = components["schemas"]["ErrorEnvelope"];

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
const DEV_SUBJECT = "local-user";

export class ApiFailure extends Error {
  constructor(
    readonly message: string,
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
  if (response.status === 204) {
    return undefined as T;
  }
  const body: unknown = await response.json();
  if (!response.ok) {
    const error = body as ErrorEnvelope;
    let message = error?.error?.message ?? "An error occurred";
    const details = error?.error?.details as
      { errors?: Array<{ msg?: string; message?: string }> } | undefined;
    if (
      details?.errors &&
      Array.isArray(details.errors) &&
      details.errors.length > 0
    ) {
      const firstError = details.errors[0];
      const specificMsg = firstError.msg || firstError.message;
      if (specificMsg) {
        message = specificMsg.replace(/^Value error,\s*/i, "");
      }
    }
    throw new ApiFailure(
      message,
      error?.error?.code ?? "unknown_error",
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

export function deleteConversation(conversationId: string): Promise<void> {
  return requestJson(`/v1/conversations/${conversationId}`, {
    method: "DELETE",
  });
}

export function createTurn(
  conversationId: string,
  content: string,
): Promise<TurnResponse> {
  const userTimezone =
    typeof Intl !== "undefined" && Intl.DateTimeFormat
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : "UTC";

  return requestJson(`/v1/conversations/${conversationId}/turns`, {
    method: "POST",
    headers: {
      "Idempotency-Key": crypto.randomUUID(),
      "X-User-Timezone": userTimezone,
    },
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
      "assistant.citation",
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

export function listDocuments(): Promise<DocumentSummary[]> {
  return requestJson("/v1/documents");
}

export function initiateDocumentUpload(
  filename: string,
): Promise<components["schemas"]["DocumentUploadResponse"]> {
  return requestJson("/v1/document-uploads", {
    method: "POST",
    body: JSON.stringify({ filename }),
  });
}

export function completeDocumentUpload(
  documentId: string,
): Promise<DocumentSummary> {
  return requestJson(`/v1/documents/${documentId}/complete`, {
    method: "POST",
  });
}

export function deleteDocument(documentId: string): Promise<DocumentSummary> {
  return requestJson(`/v1/documents/${documentId}`, {
    method: "DELETE",
  });
}

export async function uploadFileToStorage(
  uploadUrl: string,
  file: File,
): Promise<void> {
  const targetUrl = uploadUrl.startsWith("http")
    ? uploadUrl
    : `${API_URL}${uploadUrl}`;

  const response = await fetch(targetUrl, {
    method: "PUT",
    body: file,
  });

  if (!response.ok) {
    throw new Error(`Failed to upload file. Status code: ${response.status}`);
  }
}

export function getDocumentChunk(
  documentId: string,
  chunkId: string,
): Promise<DocumentChunkResponse> {
  return requestJson(`/v1/documents/${documentId}/chunks/${chunkId}`);
}

export function listGoals(
  status?: GoalResponse["status"],
): Promise<GoalResponse[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  return requestJson(`/v1/goals${query}`);
}

export function getGoal(goalId: string): Promise<GoalResponse> {
  return requestJson(`/v1/goals/${goalId}`);
}

export function createGoal(data: GoalCreateRequest): Promise<GoalResponse> {
  return requestJson("/v1/goals", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function updateGoal(
  goalId: string,
  data: GoalUpdateRequest,
): Promise<GoalResponse> {
  return requestJson(`/v1/goals/${goalId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function deleteGoal(goalId: string): Promise<GoalResponse> {
  return requestJson(`/v1/goals/${goalId}`, {
    method: "DELETE",
  });
}

export function listTasks(
  status?: TaskResponse["status"],
  goalId?: string,
): Promise<TaskResponse[]> {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (goalId) params.set("goal_id", goalId);
  const query = params.toString() ? `?${params.toString()}` : "";
  return requestJson(`/v1/tasks${query}`);
}

export function getTask(taskId: string): Promise<TaskResponse> {
  return requestJson(`/v1/tasks/${taskId}`);
}

export function createTask(data: TaskCreateRequest): Promise<TaskResponse> {
  return requestJson("/v1/tasks", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function updateTask(
  taskId: string,
  data: TaskUpdateRequest,
): Promise<TaskResponse> {
  return requestJson(`/v1/tasks/${taskId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function deleteTask(taskId: string): Promise<TaskResponse> {
  return requestJson(`/v1/tasks/${taskId}`, {
    method: "DELETE",
  });
}

export function listNotes(): Promise<NoteResponse[]> {
  return requestJson("/v1/notes");
}

export function getNote(noteId: string): Promise<NoteResponse> {
  return requestJson(`/v1/notes/${noteId}`);
}

export function createNote(data: NoteCreateRequest): Promise<NoteResponse> {
  return requestJson("/v1/notes", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function updateNote(
  noteId: string,
  data: NoteUpdateRequest,
): Promise<NoteResponse> {
  return requestJson(`/v1/notes/${noteId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function deleteNote(noteId: string): Promise<NoteResponse> {
  return requestJson(`/v1/notes/${noteId}`, {
    method: "DELETE",
  });
}

export function listReminders(status?: string): Promise<ReminderResponse[]> {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  const query = params.toString() ? `?${params.toString()}` : "";
  return requestJson(`/v1/reminders${query}`);
}

export function getReminder(reminderId: string): Promise<ReminderResponse> {
  return requestJson(`/v1/reminders/${reminderId}`);
}

export function createReminder(
  data: ReminderCreateRequest,
): Promise<ReminderResponse> {
  return requestJson("/v1/reminders", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function updateReminder(
  reminderId: string,
  data: ReminderUpdateRequest,
): Promise<ReminderResponse> {
  return requestJson(`/v1/reminders/${reminderId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function deleteReminder(reminderId: string): Promise<ReminderResponse> {
  return requestJson(`/v1/reminders/${reminderId}`, {
    method: "DELETE",
  });
}
