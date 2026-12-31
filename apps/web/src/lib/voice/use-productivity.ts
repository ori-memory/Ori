"use client";

import { useRef, useState } from "react";
import { ApiFailure, getNote, getTask, listGoals } from "@/lib/api";
import { voiceApi, type SavedVoiceShortcut } from "./api";
import {
  arrangeSchedule,
  scheduleAsText,
  shortClock,
  type ScheduleOptions,
} from "./day-schedule";
import {
  createBriefing,
  loadPlanningRecords,
  rankTasks,
  searchTerms,
  searchWorkspace,
  taskDue,
  taskReference,
  type PlanningRecords,
  type WorkspaceReference,
} from "./workspace-insights";
import { correctVoiceWhen } from "./schedule";
import type { ProductivityIntent } from "./productivity-intent";
import type { VoicePreview, VoiceView } from "./routing";

export const shortcutActions = {
  chat: "Open conversations",
  documents: "Open documents",
  tasks: "Open tasks",
  goals: "Open goals",
  notes: "Open notes",
  reminders: "Open reminders",
  morning: "Morning briefing",
  evening: "Evening briefing",
  dayPlan: "Plan my day",
  recovery: "Make a recovery plan",
} as const;

export type VoiceShortcut = Omit<SavedVoiceShortcut, "revision"> & {
  revision?: string;
};
export type ActivityEntry = {
  request: string;
  capability: string;
  outcome: string;
  elapsed: number;
  provider: "local" | "direct" | "ai";
  recordId?: string;
  confirmation?: "pending" | "confirmed" | "cancelled";
};

type Draft = {
  source: PlanningRecords;
  options: ScheduleOptions;
  referenceTime: number;
  recovery: boolean;
  accepted: boolean;
  preparation?: {
    topic: string;
    sources: WorkspaceReference[];
    unavailable: string[];
  };
};

type ProductivityView =
  | {
      kind: "results";
      title: string;
      text: string;
      items: WorkspaceReference[];
    }
  | { kind: "schedule" }
  | { kind: "shortcuts" }
  | { kind: "history" };

type Result = {
  text: string;
  touchedApi?: boolean;
  preview?: VoicePreview;
  reference?: string;
};
type OpenRecord = (
  row: WorkspaceReference,
  signal: AbortSignal,
  edit?: boolean,
) => Promise<boolean>;

function draftOptions(
  now: Date,
  tomorrow: boolean,
  budget?: number,
): ScheduleOptions {
  const end = new Date(now);
  end.setHours(tomorrow ? 48 : 24, 0, 0, 0);
  const start = tomorrow ? null : Math.ceil(+now / 60_000) * 60_000;
  return { start, dayEnd: +end, budget, omit: [], estimates: {} };
}

export function validShortcutName(value: string) {
  return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} -]{2,49}$/u.test(value.trim());
}

function shortcutNameKey(value: string) {
  return value.normalize("NFKC").trim().replace(/ +/gu, " ").toLowerCase();
}

export function useProductivity(
  navigate: (view: VoiceView) => void,
  openRecord: OpenRecord,
  stageDeadline: (
    value: string,
    record: string,
    signal: AbortSignal,
  ) => Promise<string>,
  setTheme: (target: "light" | "dark") => string,
) {
  const [view, setView] = useState<ProductivityView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [shortcuts, setShortcuts] = useState<VoiceShortcut[]>([]);
  const [savedShortcuts, setSavedShortcuts] = useState<SavedVoiceShortcut[]>(
    [],
  );
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [suggestions, setSuggestions] = useState(false);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const references = useRef<WorkspaceReference[]>([]);
  const selected = useRef<WorkspaceReference | null>(null);
  const dateDraft = useRef<{ id: string; previous?: string } | null>(null);

  function remember(items: WorkspaceReference[]) {
    references.current = items;
    selected.current = null;
    dateDraft.current = null;
  }

  function switchView(next: ProductivityView) {
    setView(next);
    if (next.kind === "results") remember(next.items);
  }

  async function saveShortcut(
    record: Pick<VoiceShortcut, "name" | "action" | "enabled"> & {
      id?: string;
      revision?: string;
      persist?: boolean;
    },
  ) {
    const name = record.name.normalize("NFKC").trim().replace(/ +/gu, " ");
    if (
      !validShortcutName(name) ||
      !Object.hasOwn(shortcutActions, record.action)
    )
      return "Choose a name of 3 to 50 letters or numbers and an available action.";
    if (
      [...shortcuts, ...savedShortcuts].some(
        (item) =>
          item.id !== record.id &&
          shortcutNameKey(item.name) === shortcutNameKey(name),
      )
    )
      return "A shortcut already uses that name.";
    if (record.persist || record.revision) {
      const data = { name, action: record.action, enabled: record.enabled };
      try {
        const saved =
          record.id && record.revision
            ? await voiceApi.updateShortcut(record.id, {
                ...data,
                revision: record.revision,
              })
            : await voiceApi.createShortcut(data);
        setSavedShortcuts((old) => [
          ...old.filter((item) => item.id !== saved.id),
          saved,
        ]);
        return "";
      } catch (error) {
        return error instanceof ApiFailure
          ? error.message
          : "Could not save the account shortcut.";
      }
    }
    if (!record.id && shortcuts.length >= 12)
      return "Remove a shortcut before adding another.";
    const next = {
      name,
      action: record.action,
      enabled: record.enabled,
      id: record.id ?? crypto.randomUUID(),
    };
    setShortcuts((old) =>
      record.id
        ? old.map((item) => (item.id === record.id ? next : item))
        : [...old, next],
    );
    return "";
  }

  async function removeShortcut(item: VoiceShortcut) {
    if (!item.revision) {
      setShortcuts((old) => old.filter(({ id }) => id !== item.id));
      return "";
    }
    try {
      await voiceApi.deleteShortcut(item.id, item.revision);
      setSavedShortcuts((old) => old.filter(({ id }) => id !== item.id));
      return "";
    } catch (error) {
      return error instanceof ApiFailure
        ? error.message
        : "Could not delete the account shortcut.";
    }
  }

  function noteActivity(entry: ActivityEntry) {
    setActivity((old) => [...old.slice(-19), entry]);
  }

  const schedule =
    draft &&
    arrangeSchedule(
      draft.source,
      draft.options,
      draft.referenceTime,
      draft.recovery,
    );

  async function showBriefing(
    period: "morning" | "evening",
    now: Date,
    signal: AbortSignal,
  ): Promise<Result> {
    const briefing = createBriefing(
      await loadPlanningRecords(signal),
      period,
      now,
    );
    switchView({ kind: "results", ...briefing });
    return { text: briefing.text, touchedApi: true };
  }

  async function makeSchedule(
    recovery: boolean,
    now: Date,
    signal: AbortSignal,
    tomorrow = false,
    budget?: number,
  ): Promise<Result> {
    if (budget !== undefined && (budget < 1 || budget > 720))
      return {
        text: "Give a planning window between one minute and twelve hours.",
      };
    const source = await loadPlanningRecords(signal);
    setDraft({
      source,
      options: draftOptions(now, tomorrow, budget),
      referenceTime: +now,
      recovery,
      accepted: false,
    });
    switchView({ kind: "schedule" });
    return {
      touchedApi: true,
      text:
        (recovery
          ? "I ranked unfinished work with missed deadlines first. "
          : "I ranked your pending tasks against deadlines and priority. ") +
        (tomorrow ? "When can you start tomorrow? " : "") +
        (budget
          ? "Give estimates for the tasks you want to schedule."
          : "How much time do you have? Give estimates for the tasks you want to schedule."),
    };
  }

  function updateOptions(options: ScheduleOptions) {
    setDraft((item) => item && { ...item, options, accepted: false });
    switchView({ kind: "schedule" });
  }

  async function execute(
    command: ProductivityIntent,
    now: Date,
    signal: AbortSignal,
  ): Promise<Result | undefined> {
    switch (command.intent) {
      case "search": {
        if (command.target.length > 120 || !searchTerms(command.target).length)
          return { text: "Give a search phrase up to 120 characters." };
        const { total, matches, unavailable } = await searchWorkspace(
          command.target,
          command.scope,
          command.summary,
          signal,
        );
        const failed = unavailable.length
          ? " Unavailable sources: " + unavailable.join(", ") + "."
          : "";
        const text = matches.length
          ? "Found " + total + " matching records." + failed
          : "No matches in the available sources." + failed;
        switchView({
          kind: "results",
          title: command.summary
            ? "Notes with relevant excerpts"
            : "Workspace results",
          text,
          items: matches,
        });
        const first = matches[0];
        return {
          text:
            text +
            (first
              ? " First result, " +
                first.title +
                (command.summary && first.detail ? ". " + first.detail : ".")
              : ""),
          touchedApi: true,
          preview:
            command.createTask &&
            command.createTask.length <= 200 &&
            first &&
            !unavailable.length
              ? { kind: "preview", action: "task", title: command.createTask }
              : undefined,
        };
      }
      case "currentNote": {
        const item = selected.current;
        if (!item || item.view !== "notes")
          return { text: "Open one note from your results first." };
        try {
          const note = await getNote(item.id);
          signal.throwIfAborted();
          const detail = note.content
            .split(/\r?\n|(?<=[.!?।])\s+/u)
            .filter(Boolean)
            .slice(0, 3)
            .join(" ")
            .slice(0, 420);
          switchView({
            kind: "results",
            title: "Selected note excerpt",
            text: "Opening passages from the selected note.",
            items: [{ ...item, title: note.title, detail }],
          });
          return {
            text: note.title + ". " + detail,
            touchedApi: true,
            reference: note.id,
          };
        } catch (error) {
          if (error instanceof ApiFailure && error.status === 404) {
            remember([]);
            return {
              text: "The selected note is unavailable.",
              touchedApi: true,
            };
          }
          throw error;
        }
      }
      case "revisionTask": {
        const item = selected.current;
        if (!item || item.view !== "notes")
          return {
            text: "Open one source note from your results first. I can then preview a revision task for it.",
          };
        const note = await getNote(item.id);
        signal.throwIfAborted();
        return {
          text: "",
          touchedApi: true,
          reference: note.id,
          preview: {
            kind: "preview",
            action: "task",
            title: ("Revise " + note.title).slice(0, 200),
          },
        };
      }
      case "staleGoals": {
        const goals = await listGoals(undefined, signal);
        const cutoff = new Date(now);
        cutoff.setDate(cutoff.getDate() - 14);
        const items = goals
          .filter(
            (item) =>
              item.status === "active" && Date.parse(item.updated_at) < +cutoff,
          )
          .sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at))
          .map(({ id, title, status, updated_at }) => ({
            id,
            title,
            status,
            view: "goals" as const,
            detail:
              "Last record update " + new Date(updated_at).toLocaleDateString(),
          }));
        const text = items.length
          ? items.length +
            " active goals have had no recorded edits for at least 14 days."
          : "No active goals have gone 14 days without a recorded edit.";
        switchView({
          kind: "results",
          title: "Goals with no recent edits",
          text,
          items: items.slice(0, 10),
        });
        return { text, touchedApi: true };
      }
      case "focus": {
        if (!suggestions)
          return {
            text: "Enable focus suggestions in Voice settings to use this feature.",
          };
        const source = await loadPlanningRecords(signal);
        const items = rankTasks(source, +now).slice(0, 3);
        const first = items[0];
        if (!first) {
          setSuggestion(null);
          return { text: "No unfinished tasks to suggest.", touchedApi: true };
        }
        const due = taskDue(first);
        const reason =
          (due < +now
            ? "Its saved deadline has passed."
            : due < +now + 86_400_000
              ? "Its saved deadline is within 24 hours."
              : "I ranked unfinished tasks by priority, deadlines, and links to active goals.") +
          " This task is marked " +
          first.priority +
          " priority.";
        setSuggestion(reason);
        const text = "Start by reviewing " + first.title + ". " + reason;
        switchView({
          kind: "results",
          title: "Focus suggestions",
          text,
          items: items.map(taskReference),
        });
        return { text, touchedApi: true, reference: first.id };
      }
      case "explainSuggestion":
        return {
          text:
            suggestions && suggestion
              ? suggestion
              : "There is no active focus suggestion.",
        };
      case "dismissSuggestion":
        if (!suggestion)
          return { text: "There is no active focus suggestion." };
        setSuggestion(null);
        if (view?.kind === "results" && view.title === "Focus suggestions") {
          setView(null);
          remember([]);
        }
        return { text: "Dismissed the current focus suggestion." };
      case "preparation": {
        const topic = command.target.trim();
        if (topic.length > 120 || !searchTerms(topic).length)
          return { text: "Give a preparation topic up to 120 characters." };
        const [source, notes] = await Promise.all([
          loadPlanningRecords(signal),
          searchWorkspace(topic, "notes", false, signal),
        ]);
        const open = rankTasks(source, +now);
        const related = open.filter((task) => {
          const terms = searchTerms(
            task.title + " " + (task.description ?? ""),
          );
          return searchTerms(topic).every((term) => terms.includes(term));
        });
        const options = {
          ...draftOptions(now, false),
          preferred: related[0]?.id,
        };
        const sources = [
          ...related.slice(0, 4).map(taskReference),
          ...notes.matches.slice(0, 4),
        ];
        remember(sources);
        setDraft({
          source,
          options,
          referenceTime: +now,
          recovery: false,
          accepted: false,
          preparation: {
            topic,
            sources,
            unavailable: notes.unavailable,
          },
        });
        switchView({ kind: "schedule" });
        return {
          text:
            "Opened a preparation plan for " +
            topic +
            ". How much time can you use today? Give estimates for the tasks you want to schedule.",
          touchedApi: true,
        };
      }
      case "briefing":
        return showBriefing(command.target, now, signal);
      case "theme":
        return { text: setTheme(command.target) };
      case "dayPlan":
      case "recovery":
        return makeSchedule(
          command.intent === "recovery",
          now,
          signal,
          command.tomorrow,
          command.budget,
        );
      case "record": {
        if (!references.current.length) return;
        const item = references.current[command.number - 1];
        if (!item)
          return { text: "Choose a numbered result from the current results." };
        const opened = await openRecord(item, signal);
        signal.throwIfAborted();
        selected.current = opened ? item : null;
        dateDraft.current = null;
        return {
          text: opened
            ? "Opened " + item.title + "."
            : item.title + " is unavailable in the current workspace view.",
          reference: opened ? item.id : undefined,
        };
      }
      case "deadlineEdit": {
        const item = command.number
          ? references.current[command.number - 1]
          : selected.current;
        if (!item || item.view !== "tasks") return;
        try {
          const current = await getTask(item.id, signal);
          const base =
            dateDraft.current?.id === item.id
              ? dateDraft.current.previous
              : (current.due_at ?? undefined);
          const namedDay =
            /^(?:tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/iu.test(
              command.value,
            );
          const value =
            namedDay && base
              ? command.value +
                " at " +
                new Date(base).getHours() +
                ":" +
                String(new Date(base).getMinutes()).padStart(2, "0")
              : command.value;
          const when = correctVoiceWhen(value, now, base);
          if (!when)
            return {
              text: "Give the new deadline with a time, such as Friday at 4 pm.",
              touchedApi: true,
            };
          if (!(await openRecord(item, signal, true)))
            return {
              text: "The selected task's edit form is unavailable. Reopen it before changing the deadline.",
              touchedApi: true,
            };
          dateDraft.current = { id: item.id, previous: when };
          selected.current = item;
          return {
            text: await stageDeadline(when, item.id, signal),
            touchedApi: true,
            reference: item.id,
          };
        } catch (error) {
          if (error instanceof ApiFailure && error.status === 404) {
            selected.current = null;
            return {
              text: "The selected task is unavailable. Run the search again.",
              touchedApi: true,
            };
          }
          throw error;
        }
      }
      case "shortcuts":
        switchView({ kind: "shortcuts" });
        try {
          setSavedShortcuts(await voiceApi.shortcuts(signal));
          return { text: "Opened voice shortcuts.", touchedApi: true };
        } catch {
          setSavedShortcuts([]);
          return {
            text: "Opened session shortcuts. Saved shortcuts could not be loaded.",
            touchedApi: true,
          };
        }
      case "runShortcut":
      case "previewShortcut": {
        const matches = ({ name }: VoiceShortcut) =>
          shortcutNameKey(name) === shortcutNameKey(command.name);
        let shortcut = shortcuts.find(matches);
        if (!shortcut) {
          try {
            const saved = await voiceApi.shortcuts(signal);
            setSavedShortcuts(saved);
            shortcut = saved.find(matches);
          } catch {
            return {
              text: "Saved shortcuts could not be loaded. Try again.",
              touchedApi: true,
            };
          }
        }
        if (!shortcut)
          return {
            text: "There is no shortcut with that name.",
            touchedApi: true,
          };
        if (command.intent === "previewShortcut")
          return {
            text:
              shortcut.name + " runs " + shortcutActions[shortcut.action] + ".",
          };
        if (!shortcut.enabled) return { text: "That shortcut is disabled." };
        if (shortcut.action === "morning" || shortcut.action === "evening")
          return showBriefing(shortcut.action, now, signal);
        if (shortcut.action === "dayPlan" || shortcut.action === "recovery")
          return makeSchedule(shortcut.action === "recovery", now, signal);
        navigate(shortcut.action);
        return { text: shortcutActions[shortcut.action] + "." };
      }
      case "history": {
        switchView({ kind: "history" });
        const last = activity.at(-1);
        return {
          text: last
            ? last.capability + ". " + last.outcome
            : "There are no recorded actions in this session.",
        };
      }
      case "replayOperation":
        return;
    }
    if (!draft || !schedule || view?.kind !== "schedule")
      return { text: "Open the plan you want to change first." };
    const options = draft.options;
    switch (command.intent) {
      case "budget": {
        if (command.minutes > 720)
          return { text: "Use a window of twelve hours or less." };
        const selectedDay = command.day
          ? draftOptions(now, command.day === "tomorrow")
          : undefined;
        const next =
          selectedDay && selectedDay.dayEnd !== options.dayEnd
            ? {
                ...options,
                dayEnd: selectedDay.dayEnd,
                start: selectedDay.start,
                notBefore: undefined,
              }
            : options;
        updateOptions({ ...next, budget: command.minutes });
        return {
          text:
            "Available time set to " +
            command.minutes +
            " minutes." +
            (next.start === null ? " When can you start?" : ""),
        };
      }
      case "startWindow": {
        const startDay = options.dayEnd - 1;
        const day =
          new Date(startDay).toDateString() === now.toDateString()
            ? "today"
            : "tomorrow";
        const parsed = correctVoiceWhen(day + " at " + command.value, now);
        if (!parsed)
          return {
            text: "Specify when you can start, for example, ‘Start at 6 pm.’",
          };
        updateOptions({ ...options, start: Date.parse(parsed) });
        return {
          text: "The window starts at " + shortClock(Date.parse(parsed)) + ".",
        };
      }
      case "moveLastBlock": {
        const last = schedule.blocks.filter((block) => block.reference).at(-1);
        const record = last?.reference;
        if (!last || !record)
          return { text: "Schedule at least one task before moving a block." };
        const today =
          new Date(options.dayEnd - 1).toDateString() === now.toDateString();
        const nextTime = correctVoiceWhen(
          (today ? "today " : "tomorrow ") + command.value,
          now,
        );
        if (!nextTime)
          return {
            text: "Give a time within the planning day, such as 6 pm or evening.",
          };
        const start = Date.parse(nextTime);
        const next = {
          ...options,
          notBefore: { ...options.notBefore, [record.id]: start },
        };
        const changed = arrangeSchedule(
          draft.source,
          next,
          draft.referenceTime,
          draft.recovery,
        );
        const moved = changed.blocks.find(
          (block) => block.reference?.id === record.id,
        );
        if (!moved || moved.start !== start)
          return {
            text: "That time conflicts with an existing block, reminder, or the available window. The draft has not changed.",
          };
        updateOptions(next);
        return {
          text:
            "Moved " +
            last.title +
            " to " +
            shortClock(start) +
            " in the draft.",
        };
      }
      case "break":
        if (command.minutes === 0)
          return {
            text: "Say how long the break should be, for example, ‘Set the break to 15 minutes.’",
          };
        if (command.minutes > 120)
          return { text: "Give a break length up to two hours." };
        updateOptions({ ...options, pause: command.minutes });
        return { text: "Breaks set to " + command.minutes + " minutes." };
      case "duration":
      case "remove": {
        const phrase =
          command.intent === "duration" && command.task
            ? searchTerms(command.task).join(" ")
            : "";
        const matches = phrase
          ? schedule.ranked.filter(({ title }) =>
              searchTerms(title).join(" ").includes(phrase),
            )
          : [];
        const task = command.number
          ? schedule.ranked[command.number - 1]
          : matches.length === 1
            ? matches[0]
            : undefined;
        if (!task) return { text: "Choose a numbered task from the plan." };
        if (command.intent === "remove") {
          updateOptions({ ...options, omit: [...options.omit, task.id] });
          return { text: "Removed " + task.title + " from this draft." };
        }
        if (command.minutes > 720)
          return { text: "Give an estimate up to twelve hours." };
        updateOptions({
          ...options,
          estimates: { ...options.estimates, [task.id]: command.minutes },
        });
        return {
          text:
            "Allocated " + command.minutes + " minutes to " + task.title + ".",
        };
      }
      case "prioritize": {
        const phrase = searchTerms(command.value).join(" ");
        const matches = phrase
          ? schedule.ranked.filter(({ title }) =>
              searchTerms(title).join(" ").includes(phrase),
            )
          : [];
        if (matches.length !== 1)
          return { text: "Give one matching task title from the draft." };
        updateOptions({ ...options, preferred: matches[0].id });
        return {
          text:
            "Prioritized " +
            matches[0].title +
            " among tasks with comparable urgency.",
        };
      }
      case "acceptSchedule":
        if (!schedule.blocks.length)
          return {
            text: "Set availability and estimate at least one task before accepting.",
          };
        setDraft({ ...draft, accepted: true });
        return {
          text: "Plan accepted in this session. Say save the plan as a note to preview a workspace write.",
        };
      case "approveScheduleSave":
      case "saveSchedule": {
        if (
          command.intent === "approveScheduleSave" &&
          !schedule.blocks.some((block) => block.reference)
        )
          return {
            text: "Set availability and estimate at least one task before saving.",
          };
        if (command.intent === "saveSchedule" && !draft.accepted)
          return { text: "Accept the schedule before saving a note." };
        const day = new Date(options.dayEnd - 1).toLocaleDateString();
        const title = draft.preparation
          ? ("Preparation for " + draft.preparation.topic + " " + day).slice(
              0,
              200,
            )
          : (draft.recovery ? "Recovery plan " : "Daily plan ") + day;
        const updated = await loadPlanningRecords(signal);
        const previousTasks = new Map(
          draft.source.tasks.map((item) => [item.id, item]),
        );
        const currentTasks = new Map(
          updated.tasks.map((item) => [item.id, item]),
        );
        const plannedIds = schedule.blocks.flatMap((item) =>
          item.reference ? [item.reference.id] : [],
        );
        const checked = arrangeSchedule(
          updated,
          options,
          draft.referenceTime,
          draft.recovery,
        );
        const content = scheduleAsText(checked);
        if (
          plannedIds.some(
            (id) =>
              previousTasks.get(id)?.updated_at !==
              currentTasks.get(id)?.updated_at,
          ) ||
          content !== scheduleAsText(schedule)
        ) {
          setDraft({ ...draft, source: updated, accepted: false });
          return {
            text: "Your workspace changed. Review and accept the refreshed plan before saving.",
            touchedApi: true,
          };
        }
        if (content.length > 2000)
          return {
            text: "Remove some blocks before saving the plan as a voice note.",
          };
        return {
          text: "",
          preview: { kind: "preview", action: "note", title, content },
        };
      }
    }
  }

  function reset() {
    remember([]);
    setView(null);
    setDraft(null);
    setActivity([]);
    setSavedShortcuts([]);
    setSuggestion(null);
  }

  return {
    view,
    draft,
    cancelSchedule: () => {
      if (view?.kind !== "schedule" || !draft) return false;
      setDraft(null);
      setView(null);
      remember([]);
      return true;
    },
    schedule,
    shortcuts: [...shortcuts, ...savedShortcuts],
    activity,
    suggestions,
    setSuggestions: (enabled: boolean) => {
      setSuggestions(enabled);
      if (!enabled) {
        setSuggestion(null);
        if (view?.kind === "results" && view.title === "Focus suggestions") {
          setView(null);
          remember([]);
        }
      }
    },
    execute,
    remember,
    noteActivity,
    saveShortcut,
    reset,
    hide: () => setView(null),
    removeShortcut,
  };
}
