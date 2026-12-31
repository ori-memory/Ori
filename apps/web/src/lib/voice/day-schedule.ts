import {
  rankTasks,
  taskDue,
  type PlanningRecords,
  type WorkspaceReference,
  taskReference,
} from "./workspace-insights";

const minute = 60_000;
export type ScheduleOptions = {
  start: number | null;
  dayEnd: number;
  budget?: number;
  pause?: number;
  estimates: Record<string, number>;
  omit: string[];
  preferred?: string;
  notBefore?: Record<string, number>;
};
export type TimeBlock = {
  start: number;
  end: number;
  title: string;
  reference?: WorkspaceReference;
};

export function arrangeSchedule(
  records: PlanningRecords,
  options: ScheduleOptions,
  referenceTime: number,
  recovery: boolean,
) {
  const ranked = rankTasks(records, referenceTime, options.preferred).filter(
    ({ id }) => !options.omit.includes(id),
  );
  const end =
    options.budget && options.start !== null
      ? Math.min(options.dayEnd, options.start + options.budget * minute)
      : null;
  const reminders = records.reminders
    .filter(
      ({ status, remind_at }) =>
        status === "pending" &&
        options.start !== null &&
        end !== null &&
        Date.parse(remind_at) >= options.start &&
        Date.parse(remind_at) <= end,
    )
    .sort((a, b) => Date.parse(a.remind_at) - Date.parse(b.remind_at));
  const blocks: TimeBlock[] = [];
  const waiting: string[] = [];
  const warnings: string[] = [];
  let cursor = options.start;
  for (const task of ranked.slice(0, 10)) {
    const due = taskDue(task);
    if (due < referenceTime)
      warnings.push(
        task.title + " is overdue. Its saved deadline stays in place.",
      );
    const estimate = options.estimates[task.id];
    if (!estimate || cursor === null || end === null) {
      waiting.push(task.title + (estimate ? "" : " needs an estimate"));
      continue;
    }
    const pause = blocks.length ? (options.pause ?? 0) * minute : 0;
    let start = Math.max(
      cursor + pause,
      options.notBefore?.[task.id] ?? cursor,
    );
    const length = estimate * minute;
    const conflicts = reminders.filter(
      (reminder) => Date.parse(reminder.remind_at) > start,
    );
    for (const reminder of conflicts) {
      const at = Date.parse(reminder.remind_at);
      if (start + length <= at) break;
      warnings.push(
        task.title +
          " overlaps the reminder " +
          reminder.title +
          " at " +
          shortClock(at) +
          ". The block moves to the reminder boundary.",
      );
      start = at;
    }
    if (start + length > end) {
      waiting.push(task.title + " does not fit in the remaining window");
      continue;
    }
    if (pause)
      blocks.push({ start: cursor, end: cursor + pause, title: "Break" });
    blocks.push({
      start,
      end: start + length,
      title: task.title,
      reference: taskReference(task),
    });
    if (due >= referenceTime && start + length > due)
      warnings.push(task.title + " would finish after its saved deadline.");
    cursor = start + length;
  }
  if (options.start === null)
    warnings.unshift("Give a start time for the planning day.");
  if (!options.budget)
    warnings.unshift("Give an available time budget before scheduling tasks.");
  if (recovery)
    warnings.push(
      "Review overdue deadlines and use the task edit form to approve any date change.",
    );
  return { ranked: ranked.slice(0, 10), blocks, reminders, waiting, warnings };
}

export function shortClock(value: number) {
  return new Date(value).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function scheduleAsText(schedule: ReturnType<typeof arrangeSchedule>) {
  return schedule.blocks
    .map(
      ({ start, end, title }) =>
        shortClock(start) + " to " + shortClock(end) + "  " + title,
    )
    .join("\n");
}
