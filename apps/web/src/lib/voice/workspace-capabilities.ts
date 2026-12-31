import { decisionCue, spokenCommand } from "./command-text";

export type CapabilityRisk =
  "read" | "ui" | "write" | "destructive" | "browser" | "security";

type ControlDefinition = readonly [
  name: string,
  risk: CapabilityRisk,
  handler?: "field",
];

// The JSX opt-in and this table are both required for a control to be callable.
// Each control delegates to its existing React handler, including native form validation.
export const workspaceCapabilities = {
  "navigation.section": ["Workspace tab", "ui"],
  "navigation.sidebar": ["Navigation menu", "ui"],
  "navigation.home": ["ORI home", "ui"],
  "navigation.main": ["Skip to content", "ui"],
  "dialog.close": ["Close dialog", "ui"],
  "workspace.retry": ["Retry", "ui"],
  "workspace.dismiss": ["Dismiss message", "ui"],
  "workspace.theme": ["Color theme", "ui"],
  "productivity.plan": ["Plan my day", "ui"],
  "productivity.search": ["Search workspace", "ui"],
  "productivity.shortcuts": ["Voice shortcuts", "ui"],
  "productivity.history": ["Voice activity", "ui"],
  "productivity.focus": ["Focus suggestions", "read"],
  "productivity.close": ["Close workspace tool", "ui"],
  "productivity.open": ["Open referenced result", "read"],
  "productivity.accept": ["Accept schedule", "ui"],
  "productivity.save": ["Preview schedule note", "ui"],
  "shortcut.edit": ["Edit shortcut", "ui"],
  "shortcut.test": ["Test shortcut", "ui"],
  "shortcut.run": ["Run shortcut", "ui"],
  "shortcut.persist": ["Save shortcut to account", "ui"],
  "shortcut.toggle": ["Enable or disable shortcut", "write"],
  "shortcut.delete": ["Delete shortcut", "destructive"],
  "shortcut.keep": ["Keep shortcut", "ui"],
  "conversation.new": ["New conversation", "write"],
  "conversation.open": ["Open conversation", "read"],
  "conversation.delete": ["Delete conversation", "destructive"],
  "conversation.message": ["Message", "ui", "field"],
  "conversation.send": ["Send message", "write"],
  "conversation.citation": ["Open citation", "read"],
  "conversation.remove_attachment": ["Remove attachment", "ui"],
  "conversation.attach": ["Attach a file", "browser"],
  "documents.open": ["Open documents", "ui"],
  "documents.upload": ["Upload a document", "browser"],
  "documents.delete": ["Delete document", "destructive"],
  "notifications.reminders": ["Open due reminders", "ui"],
  "notifications.dismiss": ["Dismiss reminder banner", "write"],
  "task.new": ["New task", "ui"],
  "task.filter": ["Task status filter", "ui"],
  "task.goal_filter": ["Goal filter", "ui", "field"],
  "task.edit": ["Edit task", "ui"],
  "task.toggle": ["Complete or reopen task", "write"],
  "task.delete": ["Delete task", "destructive"],
  "goal.new": ["New goal", "ui"],
  "goal.open": ["Open goal details", "read"],
  "goal.filter": ["Goal status filter", "ui"],
  "goal.tasks_filter": ["Related task status filter", "ui"],
  "goal.edit": ["Edit goal", "ui"],
  "goal.toggle": ["Complete or reopen goal", "write"],
  "goal.delete": ["Delete goal", "destructive"],
  "note.new": ["New note", "ui"],
  "note.edit": ["Edit or read note", "ui"],
  "note.delete": ["Delete note", "destructive"],
  "reminder.new": ["New reminder", "ui"],
  "reminder.filter": ["Reminder status filter", "ui"],
  "reminder.edit": ["Edit or reschedule reminder", "ui"],
  "reminder.dismiss": ["Dismiss reminder", "write"],
  "reminder.cancel": ["Cancel reminder", "write"],
  "reminder.delete": ["Delete reminder", "destructive"],
  "form.title": ["Title", "ui", "field"],
  "form.description": ["Description", "ui", "field"],
  "form.content": ["Content", "ui", "field"],
  "form.priority": ["Priority", "ui", "field"],
  "form.status": ["Status", "ui", "field"],
  "form.goal": ["Linked goal", "ui", "field"],
  "form.task": ["Linked task", "ui", "field"],
  "form.date": ["Date and time", "ui", "field"],
  "form.cancel": ["Cancel form", "ui"],
  "form.submit": ["Save form", "write"],
  "voice.settings": ["Voice settings", "ui"],
  "voice.layout": ["Voice panel size", "ui"],
  "voice.language": ["Language", "ui", "field"],
  "voice.playback": ["Playback voice", "ui", "field"],
  "voice.rate": ["Playback speed", "ui", "field"],
  "voice.pitch": ["Playback pitch", "ui", "field"],
  "voice.speak": ["Speak responses", "ui"],
  "voice.preview": ["Preview playback", "ui"],
  "voice.activity": ["Session activity", "ui"],
  "voice.diagnostics": ["Development diagnostics", "ui"],
  "voice.suggestions": ["Enable focus suggestions", "ui"],
  "voice.audio": ["Microphone capture", "browser"],
  "voice.share": ["External workspace sharing", "security"],
  "voice.hands_free": ["Hands-free and interruption permissions", "security"],
  "session.identity": ["Identity provider session", "security"],
} as const satisfies Record<string, ControlDefinition>;

export type ControlId = keyof typeof workspaceCapabilities;

export function voiceControl(id: ControlId, record?: string) {
  return { "data-voice-control": id, "data-voice-record": record };
}

type CompletionRestore =
  | { control: "task.toggle"; status: TaskResponse["status"] }
  | { control: "goal.toggle"; status: GoalResponse["status"] };
export type WorkspaceConfirmation = { restore?: CompletionRestore };
const confirmedClicks = new WeakMap<Event, WorkspaceConfirmation>();

export function confirmedWorkspaceClick(
  target: HTMLElement,
  confirmation: WorkspaceConfirmation = {},
) {
  const mark = (event: Event) => {
    confirmedClicks.set(event, confirmation);
  };
  target.addEventListener("click", mark, { once: true, capture: true });
  try {
    target.click();
  } finally {
    target.removeEventListener("click", mark, true);
  }
}

export function hasWorkspaceConfirmation(event: Event) {
  return Boolean(takeWorkspaceConfirmation(event));
}

export function takeWorkspaceConfirmation(event: Event) {
  const value = confirmedClicks.get(event);
  confirmedClicks.delete(event);
  return value;
}

type ConfirmedCompletion = CompletionRestore & {
  record: string;
  revision: string;
};
const completionListeners = new Set<(result: ConfirmedCompletion) => void>();

export function observeVoiceCompletions(
  listener: (result: ConfirmedCompletion) => void,
) {
  completionListeners.add(listener);
  return () => {
    completionListeners.delete(listener);
  };
}

export function publishVoiceCompletion(result: ConfirmedCompletion) {
  for (const listener of completionListeners) listener(result);
}

export function getCapability(
  target: HTMLElement,
): ControlDefinition | undefined {
  const id = target.dataset.voiceControl;
  return id && Object.hasOwn(workspaceCapabilities, id)
    ? workspaceCapabilities[id as ControlId]
    : undefined;
}

export type WorkspaceCommand =
  | { id: "numbers"; show: boolean }
  | { id: "select"; number: number }
  | {
      id:
        "inspect" | "describeForm" | "missing" | "confirm" | "cancel" | "undo";
    }
  | { id: "activate"; target: string }
  | { id: "scroll"; direction: "up" | "down" | "top" | "bottom" }
  | { id: "history"; direction: "back" | "forward" }
  | { id: "tab"; number: number }
  | {
      id: "record";
      number?: number;
      action: "open" | "edit" | "complete" | "delete";
      collection?: string;
    }
  | { id: "set"; field: string; value: string; append?: boolean }
  | { id: "field"; direction: -1 | 1 }
  | { id: "dictate"; field: string };

const numerals = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];
const ordinals = [
  "",
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
];

export function voiceNumber(value: string) {
  const token = value.trim().replace(/(?<=\d)(st|nd|rd|th)$/u, "");
  const number = /^\d{1,3}$/u.test(token)
    ? Number(token)
    : Math.max(numerals.indexOf(token), ordinals.indexOf(token));
  return number > 0 ? number : undefined;
}

export function parseWorkspaceCommand(
  input: string,
): WorkspaceCommand | undefined {
  const original = input.trim().replace(/[?!।]+$/u, "");
  const text = spokenCommand(original).toLowerCase().replace(/’/gu, "'");
  if (
    /^(?:show numbers|number the (?:controls|buttons)|put numbers on the controls)$/u.test(
      text,
    )
  )
    return { id: "numbers", show: true };
  if (
    /^(?:(?:hide|clear) numbers|take the numbers away|remove the number labels)$/u.test(
      text,
    )
  )
    return { id: "numbers", show: false };
  if (
    /^(?:what can i do (?:here|on this page|in this workspace)|describe (?:this|the) page|tell me what is on this page|what actions are available here|how can i use this page|what are my options on this screen|which actions can i take here)$/u.test(
      text,
    )
  )
    return { id: "inspect" };
  if (
    /^(?:read (?:the |this )?form(?: back to me)?|describe (?:the |this )?form)$/u.test(
      text,
    )
  )
    return { id: "describeForm" };
  if (
    /^(?:what (?:information )?is missing|check (?:the |this )?form)$/u.test(
      text,
    )
  )
    return { id: "missing" };
  if (/^(?:confirm(?: (?:it|action|this action))?)$/u.test(text))
    return { id: "confirm" };
  if (
    /^(?:cancel(?: (?:it|action|this action))?|never mind)$/u.test(text) ||
    decisionCue(text) === "cancel"
  )
    return { id: "cancel" };
  if (
    /^(?:undo|take back|reverse) (?:my |the )?(?:last action|last change|that)$/u.test(
      text,
    )
  )
    return { id: "undo" };
  if (/^(?:go forward|next page|next section)$/u.test(text))
    return { id: "history", direction: "forward" };
  if (
    /^(?:go back(?: to what i was doing)?|back|previous page|open the previous page|go to the previous section)$/u.test(
      text,
    )
  )
    return { id: "history", direction: "back" };
  const scroll = /^(?:scroll (up|down)|go to (?:the )?(top|bottom))$/u.exec(
    text,
  );
  if (scroll)
    return {
      id: "scroll",
      direction: (scroll[1] ?? scroll[2]) as "up" | "down" | "top" | "bottom",
    };
  const number =
    /^(?:choose|click|select|open|press|pick|tap) (?:(?:number|option|the (?:button|control) (?:numbered|marked)) )?(\d+|[a-z]+)$/u.exec(
      text,
    );
  if (number && voiceNumber(number[1]))
    return { id: "select", number: voiceNumber(number[1])! };
  const tab = /^open (?:the )?(.+) tab$/u.exec(text);
  if (tab && voiceNumber(tab[1]))
    return { id: "tab", number: voiceNumber(tab[1])! };
  const record =
    /^(open|edit|complete|delete) (?:the )?(\d+(?:st|nd|rd|th)?|[a-z]+) (one|result|record|task|goal|note|reminder|document)$/u.exec(
      text,
    );
  if (record && voiceNumber(record[2]))
    return {
      id: "record",
      number: voiceNumber(record[2])!,
      action: record[1] as "open" | "edit" | "complete" | "delete",
      collection: ["one", "result", "record"].includes(record[3])
        ? undefined
        : record[3],
    };
  if (
    /^(?:delete|edit|complete) (?:this|it)(?: (?:task|goal|note|reminder|record))?$/u.test(
      text,
    )
  )
    return {
      id: "record",
      action: text.split(" ")[0] as "delete" | "edit" | "complete",
    };
  const set =
    /^(fill|set|change|append to) (?:the )?(.+?) (?:with|to) (.+)$/iu.exec(
      original,
    );
  if (set)
    return {
      id: "set",
      field: set[2],
      value: set[3],
      append: set[1].toLowerCase() === "append to",
    };
  const clear =
    /^clear (?:the )?(title|description|content|date|time|message|linked goal|linked task)$/u.exec(
      text,
    );
  if (clear) return { id: "set", field: clear[1], value: "" };
  const dictate =
    /^(?:dictate|start dictation)(?: (?:in|into|for) (?:the )?(.+))?$/u.exec(
      text,
    );
  if (dictate) return { id: "dictate", field: dictate[1] ?? "" };
  const field =
    /^(?:move to|go to|focus) (?:the )?(next|previous) field$/u.exec(text);
  if (field) return { id: "field", direction: field[1] === "next" ? 1 : -1 };
  if (
    /^(?:save (?:this|the form|changes)|submit (?:this|the form))$/u.test(text)
  )
    return { id: "activate", target: "form.submit" };
  if (text === "cancel this form")
    return { id: "activate", target: "form.cancel" };
  if (text === "close this dialog")
    return { id: "activate", target: "dialog.close" };
  if (/^(?:open|expand) (?:the )?(?:sidebar|menu)$/u.test(text))
    return { id: "activate", target: "open navigation" };
  if (/^(?:close|collapse) (?:the )?(?:sidebar|menu)$/u.test(text))
    return { id: "activate", target: "close menu" };
  if (/^(?:show notifications|open due reminders)$/u.test(text))
    return { id: "activate", target: "notifications.reminders" };
  if (text === "go to settings")
    return { id: "activate", target: "voice.settings" };
  if (/^(?:send (?:the |this )?message)$/u.test(text))
    return { id: "activate", target: "conversation.send" };
  const createForm =
    /^(?:open|start) (?:a |the )?(?:new |create )?(task|goal|note|reminder) form$/u.exec(
      text,
    );
  if (createForm) return { id: "activate", target: createForm[1] + ".new" };
  const status =
    /^(?:filter(?: by)?|show only) (?:the )?(all|pending|incomplete|in progress|completed|cancelled|active|upcoming|due)(?: ones)?$/u.exec(
      text,
    );
  if (status)
    return {
      id: "activate",
      target: "filter " + (status[1] === "incomplete" ? "pending" : status[1]),
    };
  const position = /^select (?:the )?(\w+) (?:option|category)$/u.exec(text);
  if (position && voiceNumber(position[1]))
    return { id: "set", field: "", value: position[1] };
  const date =
    /^choose ((?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?: at .+)?)$/u.exec(
      text,
    );
  if (date) return { id: "set", field: "date", value: date[1] };
  const explicit =
    /^(?:activate|click|choose|select|press|open|edit|complete|reopen|delete|cancel|dismiss) (?:the )?(.+)$/u.exec(
      text,
    );
  if (explicit)
    return {
      id: "activate",
      target: explicit[0].replace(
        /^(?:activate|click|choose|select|press) (?:the )?/u,
        "",
      ),
    };
}

export const workspaceCommandExamples = {
  "navigation.history": ["Go back", "Go forward"],
  "navigation.scroll": ["Scroll down", "Go to the top"],
  "navigation.ordinal": ["Open the second tab", "Open the first result"],
  "workspace.inspect": ["What can I do here?"],
  "controls.numbers": ["Show numbers", "Choose number three", "Hide numbers"],
  "form.fields": [
    "Set priority to high",
    "Clear the description",
    "Move to the next field",
  ],
  "form.validation": [
    "Read the form back to me",
    "What information is missing?",
  ],
  "form.dictation": ["Dictate into content", "Finish dictation"],
  "form.submit": ["Save this", "Confirm action"],
} as const;

const areas: Record<string, readonly [string, string | null]> = {
  navigation: ["chat-workspace.tsx", null],
  dialog: ["ui/dialog.tsx", null],
  workspace: ["chat-workspace.tsx and collection workspaces", null],
  productivity: ["voice-panel.tsx and voice-productivity.tsx", "/v1"],
  shortcut: ["voice-productivity.tsx", null],
  conversation: ["chat-workspace.tsx", "/v1/conversations"],
  documents: ["chat-workspace.tsx", "/v1/documents"],
  notifications: ["chat-workspace.tsx", "/v1/reminders"],
  task: ["tasks-workspace.tsx and goals-workspace.tsx", "/v1/tasks"],
  goal: ["goals-workspace.tsx", "/v1/goals"],
  note: ["notes-workspace.tsx", "/v1/notes"],
  reminder: ["reminders-workspace.tsx", "/v1/reminders"],
  form: ["task, goal, note, and reminder workspaces", null],
  voice: ["voice-panel.tsx", "/v1/voice"],
  session: ["session-workspace.tsx and chat-workspace.tsx", null],
};

export function describeWorkspaceCapability(id: ControlId) {
  const [name, risk, handler] = workspaceCapabilities[id] as ControlDefinition;
  const category = id.split(".")[0];
  const [source, service] = areas[category];
  const restricted = risk === "browser" || risk === "security";
  return {
    id,
    category,
    name,
    route: "/",
    source,
    service,
    risk,
    permission: "Authenticated workspace with voice enabled",
    availableWhen:
      "The registered control is available in the current workspace or active dialog",
    status:
      risk === "browser"
        ? "BROWSER_RESTRICTED"
        : risk === "security"
          ? "SECURITY_RESTRICTED"
          : "COVERED",
    verification: "See VOICE_FEATURE_INVENTORY.md for the tested journeys",
    parameters:
      handler === "field"
        ? { value: "string, validated by the active field" }
        : {},
    example: restricted
      ? null
      : handler === "field"
        ? "Set " + name + " to a value"
        : "Choose a visible number",
    confirmation:
      risk === "write" || risk === "destructive"
        ? "Explicit confirmation"
        : "None",
    confirmationTimeoutSeconds:
      risk === "write" || risk === "destructive" ? 120 : null,
    executionHandler: restricted
      ? "Direct user gesture"
      : handler === "field"
        ? "Registered field update"
        : "Registered React control",
    recovery:
      "Resolve an available control and follow current workspace validation",
    result:
      "Spoken and visible status; persisted record remains server-authoritative",
    undo:
      id === "task.toggle" || id === "goal.toggle"
        ? "Confirm the visible inverse action"
        : null,
  } as const;
}
import type { GoalResponse, TaskResponse } from "@/lib/api";
