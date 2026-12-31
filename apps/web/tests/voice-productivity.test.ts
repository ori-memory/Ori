import { expect, it } from "vitest";
import type { ReminderResponse, TaskResponse } from "@/lib/api";
import { arrangeSchedule } from "@/lib/voice/day-schedule";
import { matchProductivityIntent } from "@/lib/voice/productivity-intent";
import { rankWorkspaceSearch } from "@/lib/voice/workspace-insights";
import { buildWorkspacePlan } from "@/lib/voice/workspace-plan";

const now = new Date(2030, 4, 6, 10);
const start = +now;
const hour = 3_600_000;
const baseTask: TaskResponse = {
  id: "task-a",
  title: "Read database notes",
  status: "pending",
  priority: "high",
  due_at: null,
  goal_id: null,
  description: null,
  created_at: now.toISOString(),
  updated_at: now.toISOString(),
};

it("ranks a title match above body text and preserves the reference identity", () => {
  expect(
    rankWorkspaceSearch(
      [
        {
          id: "task",
          view: "tasks",
          title: "Read article",
          detail: "Reread the database notes.",
        },
        {
          id: "notes",
          view: "notes",
          title: "Database notes",
          detail: "Chapter 4",
        },
        { id: "goal", view: "goals", title: "Database report" },
      ],
      "database notes",
    ).map(({ id }) => id),
  ).toEqual(["notes", "task"]);
});

it("leaves durations unknown and shifts explicit blocks past reminder boundaries", () => {
  const reminder: ReminderResponse = {
    id: "reminder",
    title: "Tutorial",
    status: "pending",
    remind_at: new Date(start + hour / 2).toISOString(),
    description: null,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
    dismissed_at: null,
    triggered_at: null,
  };
  const tasks = [
    baseTask,
    { ...baseTask, id: "task-b", title: "Write summary" },
  ];
  const records = { tasks, reminders: [reminder], goals: [] };
  const options = {
    start,
    dayEnd: start + hour * 4,
    budget: 120,
    estimates: {},
    omit: [],
  };
  expect(arrangeSchedule(records, options, start, false).blocks).toEqual([]);
  const proposal = arrangeSchedule(
    records,
    { ...options, estimates: { "task-a": 60 } },
    start,
    false,
  );
  expect(proposal.blocks).toMatchObject([
    { start: start + hour / 2, end: start + 1.5 * hour },
  ]);
  expect(proposal.waiting).toContain("Write summary needs an estimate");
  expect(proposal.warnings.join(" ")).toContain(
    "overlaps the reminder Tutorial",
  );
});

it("keeps note content literal and requires a bounded reminder series", () => {
  expect(
    matchProductivityIntent("Summarize my Operating Systems notes"),
  ).toMatchObject({
    intent: "search",
    scope: "notes",
    target: "Operating Systems",
    summary: true,
  });
  expect(
    buildWorkspacePlan("Remind me to read every evening at seven", now),
  ).toMatchObject({ error: expect.stringContaining("one to five days") });
  expect(
    buildWorkspacePlan(
      "Remind me to read every evening at seven for three days",
      now,
    ),
  ).toMatchObject({
    steps: expect.arrayContaining([
      expect.objectContaining({
        action: expect.objectContaining({ action: "reminder", title: "read" }),
      }),
    ]),
  });
});
