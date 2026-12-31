import { ApiFailure } from "@/lib/api";
import { voiceApi, type VoicePreview as Receipt } from "./api";
import {
  routeVoiceTranscript,
  type VoicePreview,
  type VoiceView,
} from "./routing";
import { voiceNumber } from "./workspace-capabilities";
import { parseVoiceWhen } from "./schedule";

type PlanStep =
  | {
      kind: "create";
      action: VoicePreview;
      key: string;
      receipt?: Receipt;
      goalStep?: number;
      recordId?: string;
    }
  | { kind: "navigate"; view: VoiceView };
export type WorkspacePlan = {
  steps: PlanStep[];
  next: number;
  expires: number;
};

export function removeUnapprovedStep(
  plan: WorkspacePlan,
  index: number,
): string | undefined {
  if (
    plan.next ||
    plan.steps.some((step) => step.kind === "create" && step.receipt)
  )
    return "Cancel the remaining operations before rewriting a plan that already started.";
  if (index < 0 || index >= plan.steps.length)
    return "Choose an existing step in the preview.";
  if (
    plan.steps.some((step) => step.kind === "create" && step.goalStep === index)
  )
    return "Remove the linked tasks before removing their goal.";
  plan.steps = plan.steps
    .filter((_, step) => step !== index)
    .map((step) =>
      step.kind === "create" &&
      step.goalStep !== undefined &&
      step.goalStep > index
        ? { ...step, goalStep: step.goalStep - 1 }
        : step,
    );
}

export function describeWorkspaceStep(step: PlanStep) {
  if (step.kind === "navigate")
    return "Open " + (step.view === "chat" ? "conversations" : step.view);
  const action = step.action;
  const time =
    "when" in action && action.when
      ? " at " + new Date(action.when).toLocaleString()
      : "";
  const content =
    action.action === "note" ? " with content: " + action.content : "";
  const dependency =
    step.goalStep === undefined
      ? ""
      : " linked to the goal in step " + (step.goalStep + 1);
  return (
    "Create " +
    action.action +
    ": " +
    action.title +
    time +
    content +
    dependency
  );
}

function buildReminderSeries(
  segment: string,
  now: Date,
): PlanStep[] | { error: string } | undefined {
  if (
    !/^remind me to .+ every (?:morning|afternoon|evening|night) at /iu.test(
      segment,
    )
  )
    return;
  const series =
    /^remind me to (.+?) every (morning|afternoon|evening|night) at (.+?) for (\w+) days?[.!]?$/iu.exec(
      segment,
    );
  const days = series && voiceNumber(series[4].toLowerCase());
  if (!series || !days || days > 5)
    return {
      error:
        "Specify a reminder title, time and one to five days for the series.",
    };
  const time = series[2] + " at " + series[3];
  const first =
    parseVoiceWhen("today " + time, now) ??
    parseVoiceWhen("tomorrow " + time, now);
  if (!first || series[1].length > 200)
    return { error: "Give a valid reminder title and time for the series." };
  const date = new Date(first);
  const hour = date.getHours();
  const steps: PlanStep[] = [];
  for (let index = 0; index < days; index++) {
    if (date.getHours() !== hour)
      return {
        error: "That local time is unavailable on one of the selected days.",
      };
    steps.push({
      kind: "create",
      key: crypto.randomUUID(),
      action: {
        kind: "preview",
        action: "reminder",
        title: series[1],
        when: date.toISOString(),
      },
    });
    date.setDate(date.getDate() + 1);
  }
  return steps;
}

export function buildWorkspacePlan(
  input: string,
  now: Date,
): WorkspacePlan | { error: string } | undefined {
  // Inline note dictation is opaque, including action-like phrases in its content.
  if (
    /^(?:create|add|make|save)\b.{0,40}\bnote\b.*\b(?:with content|with text|saying)\b/iu.test(
      input,
    )
  )
    return;
  const segments = input.split(
    /(?:,\s*(?:and\s+)?(?:then\s+)?|\s+(?:and then|then)\s+)(?=(?:add|create|make|remind|open|go to)\s)/iu,
  );
  if (segments.length < 2) {
    const series = buildReminderSeries(input.trim(), now);
    if (Array.isArray(series))
      return { steps: series, next: 0, expires: +now + 120_000 };
    return series;
  }
  if (!/^(?:add|create|make|remind|open|go to)\s/iu.test(segments[0].trim()))
    return;
  if (segments.length > 4)
    return { error: "Use up to four steps in one voice plan." };
  const steps: PlanStep[] = [];
  let mostRecentGoal: number | undefined;
  for (const segment of segments) {
    const series = buildReminderSeries(segment.trim(), now);
    if (series) {
      if (!Array.isArray(series)) return series;
      steps.push(...series);
      continue;
    }
    const tasks = /^(?:add|create|make) tasks for (.+)$/iu.exec(segment.trim());
    if (tasks) {
      if (mostRecentGoal === undefined)
        return { error: "Specify the goal before listing its tasks." };
      const titles = tasks[1]
        .replace(/[.!?]+$/u, "")
        .split(/,\s*(?:and\s+)?|\s+and\s+/iu)
        .map((title) => title.trim());
      if (
        !titles.length ||
        titles.length > 5 ||
        titles.some((title) => !title || title.length > 200)
      )
        return { error: "Give one to five task titles for the goal." };
      for (const title of titles)
        steps.push({
          kind: "create",
          action: { kind: "preview", action: "task", title },
          key: crypto.randomUUID(),
          goalStep: mostRecentGoal,
        });
      continue;
    }
    const route = routeVoiceTranscript(segment, now);
    if (route.kind === "navigate") {
      steps.push({ kind: "navigate", view: route.view });
      continue;
    }
    const relative =
      /^(?:create|add|set) (?:a )?reminder (\d+|\w+) minutes? before(?: (?:it|that|the task))?$/iu.exec(
        segment.trim(),
      );
    if (relative) {
      const previous = steps.at(-1);
      const offset = voiceNumber(relative[1].toLowerCase());
      if (
        previous?.kind === "create" &&
        previous.action.action === "task" &&
        previous.action.when &&
        offset
      ) {
        const when = new Date(
          Date.parse(previous.action.when) - offset * 60_000,
        );
        if (+when > +now) {
          steps.push({
            kind: "create",
            key: crypto.randomUUID(),
            action: {
              kind: "preview",
              action: "reminder",
              title: previous.action.title,
              when: when.toISOString(),
            },
          });
          continue;
        }
      }
      return {
        error:
          "Give the preceding task a date and time so I can schedule a future reminder.",
      };
    }
    if (route.kind !== "preview")
      return {
        error:
          "Step " +
          (steps.length + 1) +
          " needs a complete creation or navigation command. " +
          (route.kind === "clarify"
            ? route.message
            : "Use create, remind me, or open a workspace tab."),
      };
    if (route.action === "goal") mostRecentGoal = steps.length;
    steps.push({ kind: "create", action: route, key: crypto.randomUUID() });
  }
  if (steps.length > 8)
    return { error: "Use at most eight resolved operations in a voice plan." };
  return { steps, next: 0, expires: +now + 120_000 };
}

export function voiceActionBody(action: VoicePreview, goalId?: string) {
  if (action.action === "note")
    return {
      kind: action.action,
      title: action.title,
      content: action.content,
    };
  if (action.action === "reminder")
    return { kind: action.action, title: action.title, when: action.when };
  if (action.action === "task")
    return {
      kind: action.action,
      title: action.title,
      when: action.when,
      goal_id: goalId,
    };
  return { kind: action.action, title: action.title, when: action.when };
}

export async function executeWorkspacePlan(
  plan: WorkspacePlan,
  navigate: (view: VoiceView) => void,
  changed: () => void,
  signal: AbortSignal,
) {
  while (plan.next < plan.steps.length) {
    const step = plan.steps[plan.next];
    const label = describeWorkspaceStep(step);
    try {
      signal.throwIfAborted();
      if (step.kind === "navigate") {
        navigate(step.view);
      } else {
        const dependency =
          step.goalStep === undefined ? undefined : plan.steps[step.goalStep];
        const goalId =
          dependency?.kind === "create" ? dependency.recordId : undefined;
        if (step.goalStep !== undefined && !goalId)
          return {
            finished: true,
            result:
              plan.next +
              " operations completed. A required goal was unavailable. No dependent task was created.",
          };
        step.receipt ??= await voiceApi.preview(
          voiceActionBody(step.action, goalId),
          step.key,
          signal,
        );
        const result = await voiceApi.confirm(step.receipt.id, signal);
        step.recordId = result.record_id;
        changed();
      }
      plan.next++;
    } catch (error) {
      const closed =
        error instanceof ApiFailure &&
        [
          "voice_action_closed",
          "voice_action_not_found",
          "goal_not_found",
        ].includes(error.code);
      return {
        finished: closed,
        result:
          plan.next +
          " of " +
          plan.steps.length +
          " steps completed. Stopped at " +
          label +
          ". " +
          (closed
            ? "That approval is closed. Check the workspace before starting a new plan."
            : "Say confirm action to retry this step using the same approval, or cancel action."),
      };
    }
  }
  return {
    finished: true,
    result:
      "Completed all " +
      plan.steps.length +
      " steps. " +
      plan.steps.map(describeWorkspaceStep).join(". ") +
      ".",
  };
}
