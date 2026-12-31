import {
  listConversations,
  listDocuments,
  listGoals,
  listNotes,
  listReminders,
  listTasks,
  type GoalResponse,
  type ReminderResponse,
  type TaskResponse,
} from "@/lib/api";
import type { VoiceView } from "./routing";

export type WorkspaceReference = {
  id: string;
  view: VoiceView;
  title: string;
  detail?: string | null;
  due?: string | null;
  status?: string;
};

export type SearchScope = "all" | "notes" | "pending";

export function searchTerms(value: string): string[] {
  return (
    value
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  );
}

export function isOpenTask(task: TaskResponse) {
  return task.status === "pending" || task.status === "in_progress";
}

export function taskReference(task: TaskResponse): WorkspaceReference {
  return {
    id: task.id,
    view: "tasks",
    title: task.title,
    detail: task.description,
    due: task.due_at,
    status: task.status,
  };
}

export function rankWorkspaceSearch(rows: WorkspaceReference[], query: string) {
  const terms = [...new Set(searchTerms(query))];
  if (!terms.length) return [];
  return rows
    .flatMap((row) => {
      const title = new Set(searchTerms(row.title));
      const content = new Set(searchTerms(row.detail ?? ""));
      const score = terms.reduce(
        (total, term) =>
          total + (title.has(term) ? 3 : content.has(term) ? 1 : 0),
        0,
      );
      return terms.every((term) => title.has(term) || content.has(term))
        ? [{ row, score }]
        : [];
    })
    .sort((a, b) => b.score - a.score || a.row.title.localeCompare(b.row.title))
    .map(({ row }) => row);
}

function sourceExcerpt(
  row: WorkspaceReference,
  query: string,
  summary: boolean,
) {
  if (!row.detail) return undefined;
  const terms = searchTerms(query);
  const passages = row.detail.split(/[\r\n]+|(?<=[.!?।])\s+/u).filter(Boolean);
  const relevant = passages.filter((passage) =>
    searchTerms(passage).some((word) => terms.includes(word)),
  );
  return (relevant.length ? relevant : passages)
    .slice(0, summary ? 2 : 1)
    .join(" ")
    .slice(0, 280);
}

export async function searchWorkspace(
  query: string,
  scope: SearchScope,
  summary: boolean,
  signal: AbortSignal,
) {
  const requests: Partial<
    Record<VoiceView, () => Promise<WorkspaceReference[]>>
  > = {
    notes: async () =>
      (await listNotes(signal)).map((row) => ({
        id: row.id,
        view: "notes",
        title: row.title,
        detail: row.content,
      })),
    tasks: async () =>
      (await listTasks(undefined, undefined, signal))
        .filter((row) => scope !== "pending" || isOpenTask(row))
        .map(taskReference),
    goals: async () =>
      (await listGoals(undefined, signal)).map((row) => ({
        id: row.id,
        view: "goals",
        title: row.title,
        detail: row.description,
        due: row.deadline,
        status: row.status,
      })),
    reminders: async () =>
      (await listReminders(undefined, signal)).map((row) => ({
        id: row.id,
        view: "reminders",
        title: row.title,
        detail: row.description,
        due: row.remind_at,
        status: row.status,
      })),
    documents: async () =>
      (await listDocuments(signal)).map((row) => ({
        id: row.id,
        view: "documents",
        title: row.filename,
        status: row.status,
      })),
    chat: async () =>
      (await listConversations(signal)).map((row) => ({
        id: row.id,
        view: "chat",
        title: row.title,
      })),
  };
  const views: VoiceView[] =
    scope === "notes"
      ? ["notes"]
      : scope === "pending"
        ? ["tasks"]
        : ["tasks", "goals", "notes", "reminders", "documents", "chat"];
  const responses = await Promise.allSettled(
    views.map((view) => requests[view]!()),
  );
  signal.throwIfAborted();
  const unavailable = views.filter(
    (_, index) => responses[index].status === "rejected",
  );
  const rows = responses.flatMap((response) =>
    response.status === "fulfilled" ? response.value : [],
  );
  const matches = rankWorkspaceSearch(rows, query);
  return {
    total: matches.length,
    matches: matches
      .slice(0, 10)
      .map((row) => ({ ...row, detail: sourceExcerpt(row, query, summary) })),
    unavailable,
  };
}

export async function loadPlanningRecords(signal: AbortSignal) {
  const [tasks, goals, reminders] = await Promise.all([
    listTasks(undefined, undefined, signal),
    listGoals(undefined, signal),
    listReminders(undefined, signal),
  ]);
  signal.throwIfAborted();
  return { tasks, goals, reminders };
}

export type PlanningRecords = {
  tasks: TaskResponse[];
  goals: GoalResponse[];
  reminders: ReminderResponse[];
};

export function taskDue(task: TaskResponse) {
  return task.due_at ? Date.parse(task.due_at) : Number.POSITIVE_INFINITY;
}

export function rankTasks(
  records: PlanningRecords,
  now: number,
  preferred?: string,
) {
  const activeGoals = new Set(
    records.goals
      .filter(({ status }) => status === "active")
      .map(({ id }) => id),
  );
  const priority = { high: 0, medium: 1, low: 2 };
  const compare = (a: TaskResponse, b: TaskResponse) => {
    const overdue = Number(taskDue(b) < now) - Number(taskDue(a) < now);
    const time = taskDue(a) - taskDue(b);
    const soon =
      Number(taskDue(b) < now + 86_400_000) -
      Number(taskDue(a) < now + 86_400_000);
    const preference = Number(b.id === preferred) - Number(a.id === preferred);
    const goalLink =
      Number(activeGoals.has(b.goal_id ?? "")) -
      Number(activeGoals.has(a.goal_id ?? ""));
    return (
      overdue ||
      soon ||
      preference ||
      priority[a.priority] - priority[b.priority] ||
      time ||
      goalLink ||
      a.title.localeCompare(b.title) ||
      a.id.localeCompare(b.id)
    );
  };
  return records.tasks.filter(isOpenTask).sort(compare);
}

export function createBriefing(
  records: PlanningRecords,
  period: "morning" | "evening",
  now: Date,
) {
  const tomorrow = new Date(now);
  tomorrow.setHours(24, 0, 0, 0);
  const dayAfter = new Date(tomorrow);
  dayAfter.setDate(dayAfter.getDate() + 1);
  const ordered = rankTasks(records, +now);
  const overdue = ordered.filter((task) => taskDue(task) < +now);
  const due = ordered.filter(
    (task) => taskDue(task) >= +now && taskDue(task) < +tomorrow,
  );
  const next = ordered.filter(
    (task) => taskDue(task) >= +tomorrow && taskDue(task) < +dayAfter,
  );
  const reminders = records.reminders.filter(
    ({ status, remind_at }) =>
      status === "pending" &&
      Date.parse(remind_at) >= +now &&
      Date.parse(remind_at) < +dayAfter,
  );
  const completed = records.tasks.filter(
    ({ status }) => status === "completed",
  );
  const title = period === "morning" ? "Morning briefing" : "Evening briefing";
  const text = [
    overdue.length + " overdue tasks",
    due.length + " due before midnight",
    reminders.length + " reminders through tomorrow",
    ...(period === "evening"
      ? [
          completed.length + " tasks marked completed in your workspace",
          records.goals.filter(({ status }) => status === "active").length +
            " active goals",
          next.length + " tasks due tomorrow",
        ]
      : []),
  ].join(", ");
  const primary =
    period === "morning" ? ordered[0] : (overdue[0] ?? next[0] ?? ordered[0]);
  const items: WorkspaceReference[] = [
    ...new Map(
      [...overdue, ...due, ...next, ...(primary ? [primary] : [])].map(
        (task) => [task.id, taskReference(task)],
      ),
    ).values(),
  ];
  return {
    title,
    text: text + "." + (primary ? " Start with " + primary.title + "." : ""),
    items: [
      ...items.slice(0, 8),
      ...reminders.slice(0, 5).map((row): WorkspaceReference => ({
        id: row.id,
        view: "reminders",
        title: row.title,
        due: row.remind_at,
        status: row.status,
      })),
    ],
  };
}
