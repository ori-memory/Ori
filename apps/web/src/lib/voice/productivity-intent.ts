import { voiceNumber } from "./workspace-capabilities";
import { spokenCommand } from "./command-text";
import type { SearchScope } from "./workspace-insights";

export type ProductivityIntent =
  | {
      intent: "search";
      target: string;
      scope: SearchScope;
      summary: boolean;
      createTask?: string;
    }
  | { intent: "briefing"; target: "morning" | "evening" }
  | { intent: "preparation"; target: string }
  | { intent: "theme"; target: "light" | "dark" }
  | { intent: "dayPlan" | "recovery"; budget?: number; tomorrow?: boolean }
  | { intent: "budget"; minutes: number; day?: "today" | "tomorrow" }
  | { intent: "break"; minutes: number }
  | { intent: "duration"; number?: number; task?: string; minutes: number }
  | { intent: "remove"; number: number }
  | { intent: "moveLastBlock"; value: string }
  | { intent: "prioritize" | "startWindow"; value: string }
  | { intent: "deadlineEdit"; value: string; number?: number }
  | { intent: "runShortcut" | "previewShortcut"; name: string }
  | {
      intent:
        | "acceptSchedule"
        | "saveSchedule"
        | "approveScheduleSave"
        | "shortcuts"
        | "history"
        | "currentNote"
        | "revisionTask"
        | "staleGoals"
        | "focus"
        | "explainSuggestion"
        | "dismissSuggestion"
        | "replayOperation";
    }
  | { intent: "record"; number: number };

const amount = "(\\d{1,3}|[a-z]+) (minutes?|hours?)";

function inMinutes(value?: string, unit?: string) {
  if (!value || !unit) return;
  const quantity = voiceNumber(value);
  if (quantity) return quantity * (unit.startsWith("hour") ? 60 : 1);
}

export function matchProductivityIntent(
  input: string,
): ProductivityIntent | undefined {
  const raw = spokenCommand(input);
  const text = raw.toLowerCase().replace(/’/gu, "'");
  const explicitNoteTopic =
    /^(search (?:my |the )?notes for|summari[sz]e (?:my |the )?notes (?:about|on)) (.+)$/iu.exec(
      raw,
    );
  if (explicitNoteTopic)
    return {
      intent: "search",
      target: explicitNoteTopic[2],
      scope: "notes",
      summary: /^summari/iu.test(explicitNoteTopic[1]),
    };
  const planningClauses = raw.split(
    /(?:[,.!?;]+\s+|\s+and\s+(?=(?:help|make|build|plan)\b))/iu,
  );
  const [preparationClause, requestClause] = planningClauses;
  if (
    planningClauses.length === 2 &&
    /^(?:(?:can|could|would) (?:you|we) )?(?:help (?:me )?|please )?(?:map (?:it|that) out|(?:make|draft|build) (?:me )?(?:a |the )?(?:(?:study|preparation) )?(?:plan|schedule))$/iu.test(
      requestClause,
    )
  ) {
    const topic =
      /^(?:(?:i (?:ought to|have to|need to|should)|i['’]ll have to) )?(?:prepare|get ready|study) for (.+)$/iu.exec(
        preparationClause,
      )?.[1];
    if (topic) return { intent: "preparation", target: topic };
  }
  const theme = /^(?:switch to|use|turn on) (light|dark) (?:theme|mode)$/u.exec(
    text,
  );
  if (theme) return { intent: "theme", target: theme[1] as "light" | "dark" };
  const noteWorkflow =
    /^find (?:my )?(.+?) notes, (?:summari[sz]e them and )?create (?:a )?(?:(.+) task|(?:task (?:called|named) )(.+))$/iu.exec(
      raw,
    );
  if (noteWorkflow)
    return {
      intent: "search",
      target: noteWorkflow[1],
      scope: "notes",
      summary: true,
      createTask: noteWorkflow[2] ?? noteWorkflow[3],
    };
  if (/^summari[sz]e (?:this|the selected) note$/u.test(text))
    return { intent: "currentNote" };
  if (
    /^turn (?:this note|these notes|the selected note) into (?:a )?revision tasks?$/u.test(
      text,
    )
  )
    return { intent: "revisionTask" };
  const preparation =
    /^(?:(?:help me |organize (?:my work|everything) )?(?:prepare for|before) (?:my |the |an? )?(.+)|help me organize (?:my work|everything) before (?:my |the |an? )?(.+)|i have (?:my |the |an? )?(.+?) in \d+ days?\. help me prepare(?: without affecting my other commitments)?)$/iu.exec(
      raw,
    );
  if (preparation)
    return {
      intent: "preparation",
      target: preparation[1] ?? preparation[2] ?? preparation[3],
    };
  if (
    /^(?:which|show(?: me)?) (?:my )?(?:stale goals|goals (?:haven't progressed recently|with no recent activity|have not progressed recently))$/u.test(
      text,
    )
  )
    return { intent: "staleGoals" };
  if (/^(?:what should i focus on|show (?:my )?focus suggestions)$/u.test(text))
    return { intent: "focus" };
  if (/^why are you recommending (?:this|that)$/u.test(text))
    return { intent: "explainSuggestion" };
  if (/^dismiss (?:this|that|the) suggestion$/u.test(text))
    return { intent: "dismissSuggestion" };
  const search =
    /^(?:search (?:my workspace|across my records) for|look up|find (?:anything|workspace records) about) (.+)$/iu.exec(
      raw,
    );
  if (search)
    return {
      intent: "search",
      target: search[1],
      scope: "all",
      summary: false,
    };
  const typedPending =
    /^(?:what is pending|what['’]s pending) for (?:my )?(.+)$/iu.exec(raw);
  if (typedPending)
    return {
      intent: "search",
      target: typedPending[1],
      scope: "pending",
      summary: false,
    };
  const notes =
    /^(?:(?:find|search for) (?:my )?(.+) notes|(?:pull up|show(?: me)?|find|i need) (?:my )?notes (?:about|on|covering) (.+)|(?:what (?:did i write|have i (?:written|noted down))|show (?:me )?anything i (?:wrote|noted)) about (.+))$/iu.exec(
      raw,
    );
  if (notes)
    return {
      intent: "search",
      target: notes[1] ?? notes[2] ?? notes[3],
      scope: "notes",
      summary: false,
    };
  const summary =
    /^(?:(?:summari[sz]e|give me (?:a summary|the gist) of|sum up|what['’]s the gist of) (?:my |the )?(?:notes (?:about|on) (.+)|(.+) notes)|(?:summari[sz]e|sum up) what i (?:wrote|noted) about (.+))$/iu.exec(
      raw,
    );
  if (summary)
    return {
      intent: "search",
      target: summary[1] ?? summary[2] ?? summary[3],
      scope: "notes",
      summary: true,
    };
  if (
    /^(?:good morning(?: ori)?|(?:give me (?:my |the )?)?morning briefing|what should i start with today|brief me for today)$/u.test(
      text,
    )
  )
    return { intent: "briefing", target: "morning" };
  if (
    /^(?:good evening(?: ori)?|(?:give me (?:my |the )?)?evening briefing|how was my day|recap my day)$/u.test(
      text,
    )
  )
    return { intent: "briefing", target: "evening" };
  if (
    /^(?:i (?:couldn't|could not|haven't) finish(?:ed)? my work today|help me (?:catch up|recover today|reschedule unfinished work)|(?:make|create) a (?:recovery|catch-up) plan|plan my recovery|i fell behind today|what should i do about my overdue work)$/u.test(
      text,
    )
  )
    return { intent: "recovery" };
  if (
    /^(?:kal ke liye study plan banao|plan my day tomorrow|make (?:me )?a plan for tomorrow)$/u.test(
      text,
    )
  )
    return { intent: "dayPlan", tomorrow: true };
  const day = new RegExp(
    "^(?:plan (?:my day|today)|help me plan today|build a schedule for my day|schedule my day|make me a day plan|i need a plan for today|create my schedule for today)(?: for " +
      amount +
      ")?$",
    "u",
  ).exec(text);
  if (day) return { intent: "dayPlan", budget: inMinutes(day[1], day[2]) };
  const time = new RegExp(
    "^(?:i (?:only )?have|set (?:my )?availability to) " + amount + "$",
    "u",
  ).exec(text);
  const budget = inMinutes(time?.[1], time?.[2]);
  if (budget) return { intent: "budget", minutes: budget };
  const estimate = new RegExp(
    "^(?:give (?:task )?(\\w+) " +
      amount +
      "|allocate " +
      amount +
      " to task (\\w+))$",
    "u",
  ).exec(text);
  const item = estimate && voiceNumber(estimate[1] ?? estimate[6]);
  const duration = inMinutes(
    estimate?.[2] ?? estimate?.[4],
    estimate?.[3] ?? estimate?.[5],
  );
  if (item && duration)
    return { intent: "duration", number: item, minutes: duration };
  const namedDuration = new RegExp(
    "^allocate " + amount + " to (.+)$",
    "iu",
  ).exec(raw);
  const namedMinutes = inMinutes(
    namedDuration?.[1].toLowerCase(),
    namedDuration?.[2].toLowerCase(),
  );
  if (namedDuration && namedMinutes)
    return {
      intent: "duration",
      task: namedDuration[3],
      minutes: namedMinutes,
    };
  const pause = new RegExp("^set (?:the )?break to " + amount + "$", "u").exec(
    text,
  );
  const minutes = inMinutes(pause?.[1], pause?.[2]);
  if (minutes) return { intent: "break", minutes };
  if (text === "give me a longer break") return { intent: "break", minutes: 0 };
  const remove = /^remove (?:the )?(\w+) task$/u.exec(text);
  const number = remove && voiceNumber(remove[1]);
  if (number) return { intent: "remove", number };
  const preferred = /^(?:prioriti[sz]e|put first) (.+)$/iu.exec(raw);
  if (preferred) return { intent: "prioritize", value: preferred[1] };
  const start =
    /^(?:start(?: the plan)? at|move (?:the plan|this) to) (.+)$/iu.exec(raw);
  if (start) return { intent: "startWindow", value: start[1] };
  const deadline =
    /^(?:(?:change|move) (?:its|the task's|this task's) (?:deadline|due date) to|actually,? make it|change it to) (.+)$/u.exec(
      text,
    );
  if (deadline) return { intent: "deadlineEdit", value: deadline[1] };
  const deadlineOrdinal =
    /^(?:(?:change|move|reschedule|shift|set) )?(?:the )?(\w+) task(?:'s)? (?:deadline (?:to )?|due date to |to )(.+)$/u.exec(
      text,
    );
  const selection =
    deadlineOrdinal && voiceNumber(deadlineOrdinal[1].toLowerCase());
  if (deadlineOrdinal && selection)
    return {
      intent: "deadlineEdit",
      value: deadlineOrdinal[2],
      number: selection,
    };
  if (/^(?:accept (?:the |this )?plan|keep this plan)$/u.test(text))
    return { intent: "acceptSchedule" };
  if (/^(?:save|store) (?:the |this )?plan(?: as a note)?$/u.test(text))
    return { intent: "saveSchedule" };
  if (
    /^(?:show (?:my )?(?:voice )?shortcuts|manage voice shortcuts|open (?:command studio|shortcuts))$/u.test(
      text,
    )
  )
    return { intent: "shortcuts" };
  const shortcut =
    /^(run|use|start|preview|test) (?:my )?shortcut (.+)$/iu.exec(raw);
  if (shortcut)
    return {
      intent: /^(?:run|use|start)$/iu.test(shortcut[1])
        ? "runShortcut"
        : "previewShortcut",
      name: shortcut[2],
    };
  const routine = /^start my (.+)$/iu.exec(raw);
  if (routine) return { intent: "runShortcut", name: routine[1] };
  if (
    /^(?:what did you just (?:do|change)|show (?:my recent voice actions|voice activity)|why did you change this)$/u.test(
      text,
    )
  )
    return { intent: "history" };
  if (
    /^(?:repeat the previous operation|run the previous action again)$/u.test(
      text,
    )
  )
    return { intent: "replayOperation" };
  const reference =
    /^(?:open|show) (?:the )?(?:(\w+) (?:one|result)|result (\w+))$/u.exec(
      text,
    );
  const ordinal = reference && voiceNumber(reference[1] ?? reference[2]);
  if (ordinal) return { intent: "record", number: ordinal };
  return matchConversationalProductivity(raw, text);
}

function matchConversationalProductivity(
  raw: string,
  text: string,
): ProductivityIntent | undefined {
  const availability = new RegExp(
    "^(?:i (?:only )?have )?" + amount + " (today|tomorrow)$",
    "u",
  ).exec(text);
  const minutes = inMinutes(availability?.[1], availability?.[2]);
  if (availability && minutes)
    return {
      intent: "budget",
      minutes,
      day: availability[3] === "tomorrow" ? "tomorrow" : "today",
    };

  const noteTopic =
    /^(?:(?:where are|look through|search) (?:my )?notes (?:for|about|on)|(?:have i written anything|find (?:everything|what) i wrote|(?:see|bring up|show(?: me)?) (?:what|the stuff|the pieces) i (?:wrote|noted down)) (?:about|on)|show (?:me )?the stuff in (?:my )?notes about) (.+)$/iu.exec(
      raw,
    );
  if (noteTopic)
    return {
      intent: "search",
      target: noteTopic[1],
      scope: "notes",
      summary: false,
    };
  const summary =
    /^(?:(?:give me |get )?(?:a recap|the main points) (?:of|from)) (?:my )?notes (?:on|about) (.+)$/iu.exec(
      raw,
    );
  if (summary)
    return {
      intent: "search",
      target: summary[1],
      scope: "notes",
      summary: true,
    };

  const preparation =
    /^(?:(?:(?:help me |what should i do to )?(?:prepare|get ready|get organi[sz]ed)|make (?:me )?a preparation plan) for|(?:need |i need )?a plan to get ready for) (?:my |the |an? )?(.+)$/iu.exec(
      raw,
    );
  if (preparation) return { intent: "preparation", target: preparation[1] };
  const correction =
    /^(?:actually,? (?:(?:can|could|would) you )?make (?:its deadline|its due date)|change its due date to) (.+)$/u.exec(
      text,
    );
  if (correction) return { intent: "deadlineEdit", value: correction[1] };
  const push = /^push (?:back )?(?:the )?(\w+) task to (.+)$/u.exec(text);
  const taskNumber = push && voiceNumber(push[1]);
  if (push && taskNumber)
    return { intent: "deadlineEdit", number: taskNumber, value: push[2] };
  const focus = /^focus(?: more)? on (.+)$/iu.exec(raw);
  if (focus) return { intent: "prioritize", value: focus[1] };
  const moveLast =
    /^(?:move|shift|push) (?:the )?(?:last|final) (?:session|block) to (?:the )?(.+)$/iu.exec(
      raw,
    );
  if (moveLast) return { intent: "moveLastBlock", value: moveLast[1] };
  if (
    /^which (?:thing|task|priority) deserves my attention(?: right now)?$/u.test(
      text,
    )
  )
    return { intent: "focus" };
  if (
    /^(?:explain why you suggested|why did you suggest) (?:this|that)$/u.test(
      text,
    )
  )
    return { intent: "explainSuggestion" };
  if (
    /^(?:that|this) looks good[, ]+(?:now )?save (?:it|the plan)$/u.test(text)
  )
    return { intent: "approveScheduleSave" };
  const shortcut = /^(?:run|use|start|play) (?:my )?(.+) shortcut$/iu.exec(raw);
  if (shortcut) return { intent: "runShortcut", name: shortcut[1] };
}
