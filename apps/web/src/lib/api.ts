import type { components } from "@/generated/api";
import validateStreamEvent from "@/generated/stream-validator.cjs";
import { addIdentity, expireIdentity } from "@/lib/auth";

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
// Reminder links added by this client are optional for server responses.
export type ReminderResponse = components["schemas"]["ReminderResponse"] & {
  goal_id?: string | null;
  task_id?: string | null;
};
export type ReminderCreateRequest =
  components["schemas"]["ReminderCreateRequest"];
export type ReminderUpdateRequest =
  components["schemas"]["ReminderUpdateRequest"];
export type EvaluationRunSummary = components["schemas"]["StoredEvaluationRun"];
export type EvaluationReport = components["schemas"]["EvaluationReport"];
export type EvaluationDatasetSummary = components["schemas"]["DatasetSummary"];

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export function apiUrl(path: string): string {
  return `${API_URL}${path}`;
}

export class ApiFailure extends Error {
  constructor(
    readonly message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fallbackMessage(status: number): string {
  if (status === 401) return "Sign in to continue.";
  if (status === 403) return "You do not have access to this resource.";
  if (status === 429) return "Too many requests. Try again shortly.";
  return `ORI could not complete the request (HTTP ${status}).`;
}

export async function requestJson<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  await addIdentity(headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const timeout = AbortSignal.timeout(30_000);
  const signal = init?.signal
    ? AbortSignal.any([timeout, init.signal])
    : timeout;
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${API_URL}${path}`, { ...init, headers, signal });
    if (response.status === 204) return undefined as T;
    text = await response.text();
  } catch (error) {
    if (
      timeout.aborted ||
      (error instanceof DOMException && error.name === "TimeoutError")
    ) {
      throw new ApiFailure("The request timed out.", "request_timeout", 0);
    }
    if (init?.signal?.aborted) {
      throw new ApiFailure(
        "The request was cancelled.",
        "request_cancelled",
        0,
      );
    }
    throw new ApiFailure(
      "Could not reach ORI. Check your connection.",
      "network_error",
      0,
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    if (response.ok) {
      throw new ApiFailure(
        "ORI returned an unreadable response.",
        "invalid_response",
        response.status,
      );
    }
  }
  if (response.ok) return body as T;
  if (response.status === 401) await expireIdentity();

  const error = isRecord(body) && isRecord(body.error) ? body.error : {};
  const code =
    typeof error.code === "string" ? error.code : `http_${response.status}`;
  const details = isRecord(error.details) ? error.details.errors : null;
  const first =
    Array.isArray(details) && isRecord(details[0]) ? details[0] : {};
  const detail = first.msg ?? first.message;
  const message =
    typeof detail === "string"
      ? detail.replace(/^Value error,\s*/i, "")
      : error.message;
  throw new ApiFailure(
    typeof message === "string" ? message : fallbackMessage(response.status),
    code,
    response.status,
  );
}

export function getEvaluationDataset(): Promise<EvaluationDatasetSummary> {
  return requestJson("/v1/evaluations/dataset");
}

export function listEvaluationRuns(
  limit = 25,
): Promise<EvaluationRunSummary[]> {
  return requestJson(`/v1/evaluations/runs?limit=${limit}`);
}

export function runEvaluation(): Promise<EvaluationRunSummary> {
  return requestJson("/v1/evaluations/runs", {
    method: "POST",
    body: JSON.stringify({ mode: "simulation" }),
  });
}

export function getEvaluationRun(runId: string): Promise<EvaluationReport> {
  return requestJson(`/v1/evaluations/runs/${encodeURIComponent(runId)}`);
}

export async function downloadEvaluation(
  runId: string,
  format: "json" | "csv",
): Promise<Blob> {
  const headers = new Headers({
    Accept: format === "csv" ? "text/csv" : "application/json",
  });
  await addIdentity(headers);
  const response = await fetch(
    `${API_URL}/v1/evaluations/runs/${encodeURIComponent(runId)}/export?format=${format}`,
    { headers, signal: AbortSignal.timeout(30_000) },
  );
  if (!response.ok) {
    if (response.status === 401) await expireIdentity();
    throw new ApiFailure(
      fallbackMessage(response.status),
      `http_${response.status}`,
      response.status,
    );
  }
  return response.blob();
}

export function listConversations(
  signal?: AbortSignal,
): Promise<ConversationSummary[]> {
  return requestJson("/v1/conversations", { signal });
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

export type TurnAttachmentInput = {
  filename: string;
  mime_type: string;
  data_base64: string;
};

export function createTurn(
  conversationId: string,
  content: string,
  idempotencyKey: string = crypto.randomUUID(),
  attachments?: TurnAttachmentInput[],
): Promise<TurnResponse> {
  const userTimezone =
    typeof Intl !== "undefined" && Intl.DateTimeFormat
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : "UTC";

  return requestJson(`/v1/conversations/${conversationId}/turns`, {
    method: "POST",
    headers: {
      "Idempotency-Key": idempotencyKey,
      "X-User-Timezone": userTimezone,
    },
    body: JSON.stringify(
      attachments && attachments.length > 0
        ? { content, attachments }
        : { content },
    ),
  });
}

export function turnEventsUrl(turnId: string): string {
  return `${API_URL}/v1/turns/${turnId}/events`;
}

export function parseStreamEvent(data: string): StreamEvent {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    throw new ApiFailure("Invalid stream JSON.", "invalid_event", 0);
  }
  if (
    !isRecord(value) ||
    value.schema_version !== 1 ||
    typeof value.event_type !== "string" ||
    !validateStreamEvent(value)
  ) {
    throw new ApiFailure("Invalid stream event.", "invalid_event", 0);
  }
  return value;
}

export async function streamHeaders(lastEventId?: string): Promise<Headers> {
  const headers = new Headers({ Accept: "text/event-stream" });
  await addIdentity(headers);
  if (lastEventId) headers.set("Last-Event-ID", lastEventId);
  return headers;
}

export function listDocuments(
  signal?: AbortSignal,
): Promise<DocumentSummary[]> {
  return requestJson("/v1/documents", { signal });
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
  const target = new URL(uploadUrl, API_URL);
  if (target.origin !== new URL(API_URL).origin)
    throw new ApiFailure(
      "Unrecognized upload destination.",
      "invalid_upload_url",
      0,
    );
  const headers = new Headers();
  await addIdentity(headers);
  const response = await fetch(target.href, {
    method: "PUT",
    headers,
    body: file,
    signal: AbortSignal.timeout(120_000),
    redirect: "error",
  });

  if (!response.ok) {
    if (response.status === 401) await expireIdentity();
    throw new ApiFailure(
      fallbackMessage(response.status),
      "upload_failed",
      response.status,
    );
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
  signal?: AbortSignal,
): Promise<GoalResponse[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  return requestJson(`/v1/goals${query}`, { signal });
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
  signal?: AbortSignal,
): Promise<TaskResponse[]> {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (goalId) params.set("goal_id", goalId);
  const query = params.toString() ? `?${params.toString()}` : "";
  return requestJson(`/v1/tasks${query}`, { signal });
}

export function getTask(
  taskId: string,
  signal?: AbortSignal,
): Promise<TaskResponse> {
  return requestJson(`/v1/tasks/${taskId}`, { signal });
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

export function listNotes(signal?: AbortSignal): Promise<NoteResponse[]> {
  return requestJson("/v1/notes", { signal });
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

function getReminderLinks(): Record<
  string,
  { goal_id?: string | null; task_id?: string | null }
> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem("ori_reminder_links") || "{}");
  } catch {
    return {};
  }
}

export async function listReminders(
  status?: string,
  signal?: AbortSignal,
): Promise<ReminderResponse[]> {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  const query = params.toString() ? `?${params.toString()}` : "";
  const items: ReminderResponse[] = await requestJson(`/v1/reminders${query}`, {
    signal,
  });
  const links = getReminderLinks();
  return items.map((r) => ({
    ...r,
    goal_id: r.goal_id ?? links[r.id]?.goal_id ?? null,
    task_id: r.task_id ?? links[r.id]?.task_id ?? null,
  }));
}

export function getReminder(reminderId: string): Promise<ReminderResponse> {
  return requestJson(`/v1/reminders/${reminderId}`);
}

export async function createReminder(
  data: ReminderCreateRequest,
): Promise<ReminderResponse> {
  const created: ReminderResponse = await requestJson("/v1/reminders", {
    method: "POST",
    body: JSON.stringify(data),
  });
  if (typeof window !== "undefined" && (data.goal_id || data.task_id)) {
    const links = getReminderLinks();
    links[created.id] = {
      goal_id: data.goal_id ?? null,
      task_id: data.task_id ?? null,
    };
    localStorage.setItem("ori_reminder_links", JSON.stringify(links));
  }
  return {
    ...created,
    goal_id: created.goal_id ?? data.goal_id ?? null,
    task_id: created.task_id ?? data.task_id ?? null,
  };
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
