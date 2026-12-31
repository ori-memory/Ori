import {
  listConversations,
  listDocuments,
  listGoals,
  listNotes,
  listReminders,
  listTasks,
} from "@/lib/api";
import { translateCommand } from "./locale";
import { decisionCue, isOutsideWorkspace, spokenCommand } from "./command-text";
import { parseVoiceWhen, scheduleStart } from "./schedule";

export const VOICE_LANGUAGES = ["en-IN", "en-US", "hi-IN", "te-IN"] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number];
export type VoiceView =
  "chat" | "documents" | "notes" | "tasks" | "goals" | "reminders";
export type VoiceCollection = Exclude<VoiceView, "chat"> | "conversations";
export type VoiceLocalAction =
  | "stopSpeaking"
  | "repeat"
  | "back"
  | "settings"
  | "clear"
  | "end"
  | "faster"
  | "slower"
  | "help"
  | "stopListening"
  | "confirm"
  | "cancel"
  | "hold"
  | "mute"
  | "unmute";
type VoiceFilter =
  | "open"
  | "overdue"
  | "completed"
  | "active"
  | "upcoming"
  | "week"
  | "today"
  | "ready"
  | "processing"
  | "failed";

export type VoiceRead = {
  kind: "read";
  collection: VoiceCollection;
  filter?: VoiceFilter;
  openOnly?: boolean;
  query?: string;
  countOnly?: boolean;
  goalProgress?: boolean;
  highPriority?: boolean;
};

export type VoicePreview = { kind: "preview"; title: string } & (
  | { action: "task" | "goal"; when?: string }
  | { action: "note"; content: string }
  | { action: "reminder"; when: string }
);

export type ActionDraft = {
  action: VoicePreview["action"];
  need: "title" | "when" | "content";
  title?: string;
  when?: string;
  referenceWhen?: string;
  content?: string;
};

export type VoiceRoute =
  | { kind: "empty" }
  | { kind: "local"; action: VoiceLocalAction }
  | { kind: "local"; action: "language"; language: VoiceLanguage }
  | { kind: "navigate"; view: VoiceView }
  | { kind: "detail"; collection: "tasks"; id: string }
  | VoiceRead
  | VoicePreview
  | { kind: "clarify"; message: string; draft?: ActionDraft }
  | { kind: "unsupported"; message: string }
  | { kind: "ai"; text: string };

export const VOICE_COMMAND_EXAMPLES = [
  "Open conversations",
  "Open documents",
  "Open tasks",
  "Open goals",
  "Open notes",
  "Open reminders",
  "List my open tasks",
  "What tasks are due today?",
  "How many completed tasks do I have?",
  "Show my active goals",
  "List my upcoming reminders",
  "Show reminders due today",
  "Find notes about budget",
  "Find documents called syllabus",
  "Which documents are ready?",
  "List my conversations",
  "Create a task called Review the report",
  "Create a goal called Revise the portfolio",
  "Create a note called Review with content Add a summary",
  "Remind me to send the report tomorrow at 6 pm",
  "Confirm action",
  "Cancel action",
  "Repeat that",
  "Switch to Indian English",
  "Stop speaking",
] as const;

const localCommands: ReadonlyArray<readonly [RegExp, VoiceLocalAction]> = [
  [
    /^(?:stop speaking|stop talking|interrupt|be quiet|quit talking(?: already)?)$/u,
    "stopSpeaking",
  ],
  [
    /^(?:repeat(?: that| (?:the )?previous answer)?|say (?:that again|it one more time)|replay(?: the response)?)$/u,
    "repeat",
  ],
  [/^(?:go back|previous page|back)$/u, "back"],
  [
    /^(?:(?:open|show) (?:voice )?settings|voice settings|change (?:the )?(?:voice|language))$/u,
    "settings",
  ],
  [
    /^(?:clear (?:the |this )?(?:voice )?conversation|clear transcript)$/u,
    "clear",
  ],
  [
    /^(?:close (?:the )?(?:assistant|voice)|end (?:the )?(?:conversation|voice session)|goodbye)$/u,
    "end",
  ],
  [/^(?:speak faster|increase (?:the )?speaking speed|speed up)$/u, "faster"],
  [/^(?:speak slower|decrease (?:the )?speaking speed|slow down)$/u, "slower"],
  [
    /^(?:help|what can i say|show (?:the |available )?commands|voice commands)$/u,
    "help",
  ],
  [/^(?:stop listening|stop recording)$/u, "stopListening"],
  [
    /^(?:(?:yes|yep)[, ]+)?confirm(?: (?:it|(?:this |the )?action))?$/u,
    "confirm",
  ],
  [
    /^(?:cancel(?: (?:it|(?:this |the )?action))?|no|(?:nope[, ]+)?never ?mind|drop the pending action|actually skip that|don't confirm (?:it|that))$/u,
    "cancel",
  ],
  [
    /^(?:mute(?: (?:the )?(?:mic|microphone))?|turn off (?:the )?(?:mic|microphone))$/u,
    "mute",
  ],
  [/^unmute(?: (?:the )?(?:mic|microphone))?$/u, "unmute"],
];

const languageNames = new Map<string, VoiceLanguage>([
  ["indian english", "en-IN"],
  ["en-in", "en-IN"],
  ["english", "en-US"],
  ["american english", "en-US"],
  ["us english", "en-US"],
  ["en-us", "en-US"],
  ["hindi", "hi-IN"],
  ["हिंदी", "hi-IN"],
  ["hi-in", "hi-IN"],
  ["telugu", "te-IN"],
  ["తెలుగు", "te-IN"],
  ["te-in", "te-IN"],
]);

const collectionNames = new Map<string, VoiceCollection>([
  ["conversations", "conversations"],
  ["chats", "conversations"],
  ["documents", "documents"],
  ["files", "documents"],
  ["uploads", "documents"],
  ["tasks", "tasks"],
  ["to dos", "tasks"],
  ["to-do list", "tasks"],
  ["todos", "tasks"],
  ["goals", "goals"],
  ["notes", "notes"],
  ["reminders", "reminders"],
]);
const collections =
  "conversations|chats|documents|files|uploads|tasks|to dos|to-do list|todos|goals|notes|reminders";
const filterChoices: Record<VoiceCollection, readonly VoiceFilter[]> = {
  conversations: [],
  documents: ["ready", "processing", "failed"],
  tasks: ["open", "completed", "today", "upcoming", "week", "overdue"],
  goals: ["active", "completed", "today", "week"],
  notes: [],
  reminders: ["upcoming", "today"],
};
const listPattern = new RegExp(
  `^(?:list|show(?: me)?|read(?: out)?|what(?: are| is on)?|what's on|which|do i have any|how many) (?:all |any |my |the )?(?:(open|pending|completed|active|upcoming|ready|processing|failed) )?(?:my )?(${collections})(?: (?:are )?(?:(?:due |for )?(today)|(open|pending|completed|active|upcoming|ready|processing|failed)))?(?: do i have)?$`,
  "u",
);
const searchPattern = new RegExp(
  `^(?:find|search(?: for)?|look for) (?:my )?(${collections}) (?:about|called|named|for|matching|with) (.+)$`,
  "iu",
);
const navigationPattern = new RegExp(
  `^(?:open(?: up)?|(?:go|jump) (?:over )?(?:to|into)|take me (?:over )?to|switch (?:over )?to|bring up|pull up) (?:the |my )?(chat|${collections})(?: (?:page|tab|workspace|view|section|area))?$`,
  "u",
);

function controlText(value: string) {
  return spokenCommand(value)
    .toLowerCase()
    .replace(/[“”]/gu, '"')
    .replace(/[’]/gu, "'")
    .replace(/^(?:(?:hey|hi|hello)[, ]+)?ori[, ]+/u, "")
    .replace(/^(?:please|pls|kindly)[, ]+/u, "")
    .replace(/[.!?।]+$/u, "")
    .replace(/,?\s+please$/u, "")
    .replace(
      /^(?:can|could|would) you (?:please )?(?=show |list |open |say )/u,
      "",
    )
    .replace(/^(?:sho|lemme see) /u, "show ")
    .replace(/\boutstanding (?=tasks$)/u, "open ")
    .replace(/\bupcomming (?=reminders$)/u, "upcoming ")
    .replace(/\btaks$/u, "tasks")
    .replace(/\bremidners$/u, "reminders")
    .trim();
}

function contentText(value: string) {
  return value
    .replace(/^(?:(?:hey|hi|hello)[, ]+)?ori[, ]+/iu, "")
    .replace(/^(?:please|pls|kindly)[, ]+/iu, "")
    .replace(/^(?:can|could|would|will) (?:you|we|i) (?:please )?/iu, "")
    .trim();
}

function unquote(value: string) {
  return value
    .trim()
    .replace(/^["“]([^\n]+)["”]$/u, "$1")
    .trim();
}

function resolveFilter(value: string | undefined, collection: VoiceCollection) {
  const requested = value === "pending" ? "open" : value;
  return filterChoices[collection].find((filter) => filter === requested);
}

function cleanTranscript(value: string) {
  return value
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

const dateHelp =
  "Give a future time, like tomorrow at 6 pm or an ISO date and time with a timezone.";

export function dictatedNote(content: string): VoiceRoute {
  if (!content || content.length > 2000)
    return {
      kind: "clarify",
      message: "Keep the note under 2,000 characters.",
      draft: { action: "note", need: "title" },
    };
  const title =
    content
      .split(/[,\n.!?।]/u, 1)[0]
      .trim()
      .slice(0, 70) || "Voice note";
  return { kind: "preview", action: "note", title, content };
}

function parsePreview(value: string, now: Date): VoiceRoute | undefined {
  value = value
    .replace(/^remid (?=me to )/iu, "remind ")
    .replace(/^((?:add|create|make) (?:a )?)taks\b/iu, "$1task");
  const reminder =
    /^(?:remind me to |(?:set|schedule|add|create|put) (?:a )?reminder(?: called| named| to| for)?(?:\s+|$))(.*)$/iu.exec(
      value,
    );
  const create =
    /^(?:add|create|make|save|set up) (?:me )?(?:a new |a |new )?(task|to-?do|goal|note)(?: called| named| titled)?(?:\s+|$)(.*)$/iu.exec(
      value,
    );
  const listTask =
    /^(?:put (.+) on|add (.+) to) (?:my|the) (?:task list|to-do list)$/iu.exec(
      spokenCommand(value),
    );
  if (!reminder && !create && !listTask) return undefined;
  const action = reminder
    ? "reminder"
    : listTask
      ? "task"
      : create?.[1].toLowerCase().replace(/^to-?do$/u, "task");
  const input = reminder
    ? reminder[1]
    : (create?.[2] ?? listTask?.[1] ?? listTask?.[2] ?? "");
  if (action === "note") {
    const dictation =
      /^(?:saying|with (?:the )?(?:content|text))\s+(.+)$/isu.exec(input);
    if (dictation) return dictatedNote(dictation[1].trim());
  }
  const body = input
    .replace(/[!?]+$/u, "")
    .replace(/\s+please\.?$/iu, "")
    .trim();
  if (
    action !== "note" &&
    /\b(?:and|or)\s+(?:(?:then|also)\s+)?(?:(?:set|create|add|make|schedule)\s+)?(?:a |an |another )(?:new )?(?:task|to-?do|goal|note|reminder)\b/iu.test(
      body,
    )
  )
    return {
      kind: "clarify",
      message: "Give one action at a time so I can preview it.",
    };
  if (action === "note") {
    const note =
      /^(.+?)\s+(?:with content|with the text|saying):?\s+(.+)$/iu.exec(body);
    if (!note)
      return {
        kind: "clarify",
        message:
          body.length > 200
            ? "Give the note a title up to 200 characters."
            : body
              ? "What should the note say?"
              : "What would you like to call the note?",
        draft:
          body && body.length <= 200
            ? {
                action: "note",
                need: "content",
                title: unquote(body),
              }
            : { action: "note", need: "title" },
      };
    const title = unquote(note[1]);
    const content = unquote(note[2]);
    if (title && title.length <= 200 && content && content.length <= 2000) {
      return { kind: "preview", action, title, content };
    }
    return {
      kind: "clarify",
      message:
        "Use a note title up to 200 characters and text up to 2,000 characters.",
    };
  }

  if (action !== "task" && action !== "goal" && action !== "reminder")
    return undefined;
  const timedBody = scheduleStart.exec(body);
  const unclearDate =
    /(?:^|\s)(?:(?:on|by|for)\s+\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|(?:this|next) (?:week|month|year))$/iu.exec(
      body,
    );
  const dateSuffix = timedBody ?? unclearDate;
  const when = timedBody
    ? parseVoiceWhen(timedBody[1].replace(/\.$/u, ""), now)
    : undefined;
  const rawTitle = (
    dateSuffix ? body.slice(0, dateSuffix.index) : body
  ).replace(/\.$/u, "");
  const title = unquote(
    action === "task" || action === "goal"
      ? rawTitle.replace(/^to\s+/iu, "")
      : rawTitle,
  );
  if (!title || title.length > 200)
    return {
      kind: "clarify",
      message: `What would you like to call the ${action}?`,
      draft: { action, need: "title", when },
    };
  if (
    !timedBody &&
    (action === "reminder" || /\s(?:due|by)\s/u.test(body.toLowerCase()))
  ) {
    return {
      kind: "clarify",
      message: dateHelp,
      draft: { action, need: "when", title },
    };
  }
  if ((timedBody || unclearDate) && !when)
    return {
      kind: "clarify",
      message: dateHelp,
      draft: { action, need: "when", title },
    };
  if (action === "task" && !when && /^to\s+/iu.test(rawTitle))
    return {
      kind: "clarify",
      message: "When is it due? Give a date and time, or say no deadline.",
      draft: { action, need: "when", title },
    };
  if (action === "reminder" && when)
    return { kind: "preview", action, title, when };
  if (action === "task" || action === "goal")
    return { kind: "preview", action, title, ...(when ? { when } : {}) };
  return undefined;
}

export function routeVoiceTranscript(
  input: string,
  now = new Date(),
): VoiceRoute {
  const original = cleanTranscript(input);
  const translated = translateCommand(original);
  if (translated) return routeVoiceTranscript(translated.text, now);
  const control = controlText(original);
  if (!control) return { kind: "empty" };
  if (original.length > 2000)
    return {
      kind: "clarify",
      message: "Please keep the request under 2,000 characters.",
    };
  const local = localCommands.find(([pattern]) => pattern.test(control));
  if (local) return { kind: "local", action: local[1] };
  if (
    /^(?:repeat|say) (?:what you (?:just )?said|your (?:last|previous) (?:reply|answer))(?: again)?$/u.test(
      control,
    )
  )
    return { kind: "local", action: "repeat" };
  const decision = decisionCue(control);
  if (decision) return { kind: "local", action: decision };
  if (
    /^(?:(?:no|wait)[, ]+)?(?:leave|keep) (?:it|this|that|the (?:preview|action)) pending$/u.test(
      control,
    )
  )
    return { kind: "local", action: "hold" };
  if (/^not save (?:it|this|that) yet$/u.test(control))
    return { kind: "local", action: "hold" };
  if (
    /^what (?:have i got left|do i still need) to do before (?:dinner|lunch|the meeting)$/u.test(
      control,
    )
  )
    return {
      kind: "clarify",
      message:
        "I can show your open tasks. Give the exact deadline or ask for tasks due today.",
    };
  if (isOutsideWorkspace(original))
    return {
      kind: "unsupported",
      message:
        "I can only act on supported controls and records in your workspace.",
    };
  if (
    /^(?:what do i still need to (?:finish|do)|what is left on my plate|what work is still outstanding|anything i still need to do|(?:show(?: me)?|see) (?:the |my )?(?:things|work|tasks) (?:i haven't finished|that (?:hasn't|haven't) been (?:done|finished) yet))$/u.test(
      control,
    )
  )
    return { kind: "read", collection: "tasks", filter: "open" };
  if (
    /^(?:anything left for today|what is due today|what have i got left today)$/u.test(
      control,
    )
  )
    return {
      kind: "read",
      collection: "tasks",
      filter: "today",
      openOnly: true,
    };
  const queryText = spokenCommand(original);
  const todayTopic =
    /^(?:which tasks (?:about|on) (.+) are due today|anything left to do today for (.+))$/iu.exec(
      queryText,
    );
  if (todayTopic)
    return {
      kind: "read",
      collection: "tasks",
      filter: "today",
      openOnly: true,
      query: todayTopic[1] ?? todayTopic[2],
    };
  const openTopic =
    /^(?:have i got unfinished work for|show(?: me)? (?:my )?outstanding work on|show(?: me)? what is unfinished for) (.+)$/iu.exec(
      queryText,
    );
  if (openTopic)
    return {
      kind: "read",
      collection: "tasks",
      filter: "open",
      query: openTopic[1],
    };
  if (
    /^(?:take me to|show(?: me)?|list) (?:my )?(?:important work|high[ -]priority tasks)$/u.test(
      control,
    )
  )
    return {
      kind: "read",
      collection: "tasks",
      filter: "open",
      highPriority: true,
    };
  if (
    /^(?:show (?:me )?(?:my )?overdue tasks|what work have i missed|which deadlines have i missed)$/u.test(
      control,
    )
  )
    return { kind: "read", collection: "tasks", filter: "overdue" };
  if (
    /^(?:what deadlines do i have this week|review my deadlines)$/u.test(
      control,
    )
  )
    return {
      kind: "read",
      collection: "tasks",
      filter: "week",
      openOnly: true,
    };
  if (/^(?:what tasks have i finished|any jobs left to do)$/u.test(control))
    return {
      kind: "read",
      collection: "tasks",
      filter: control.startsWith("what") ? "completed" : "open",
    };
  if (/^which reminders will fire today$/u.test(control))
    return { kind: "read", collection: "reminders", filter: "today" };
  if (/^what (?:tasks|to dos|todos) do i have (?:pending|open)$/u.test(control))
    return { kind: "read", collection: "tasks", filter: "open" };
  if (/^(?:today|tomorrow)(?: only)?,\s+remind me to\b/u.test(control)) {
    const prefix = /^(today|tomorrow)(?: only)?,\s+(.+)$/iu.exec(
      contentText(original),
    );
    if (prefix) return routeVoiceTranscript(`${prefix[2]} ${prefix[1]}`, now);
  }

  if (/^(?:what can (?:you|ori) do|what do you do)$/u.test(control))
    return { kind: "local", action: "help" };
  if (
    /^(?:(?:show|list) (?:my )?|what are (?:my )?)upcoming deadlines$/u.test(
      control,
    )
  )
    return { kind: "read", collection: "tasks", filter: "upcoming" };
  if (
    /^(?:(?:show(?: me)? )?(?:my )?goal progress|how are my goals doing)$/u.test(
      control,
    )
  )
    return { kind: "read", collection: "goals", goalProgress: true };
  const week =
    /^(?:show(?: me)?|list|what(?: are)?) (?:my )?(tasks|goals)(?: are)?(?: due)? this week$/u.exec(
      control,
    );
  if (week)
    return {
      kind: "read",
      collection: week[1] === "tasks" ? "tasks" : "goals",
      filter: "week",
    };

  const navigation = navigationPattern.exec(control);
  if (/^(?:open|go to|take me to) (?:the )?dashboard$/u.test(control))
    return {
      kind: "unsupported",
      message: "There is no dashboard in this workspace.",
    };
  const page =
    navigation &&
    (navigation[1] === "chat"
      ? "conversations"
      : collectionNames.get(navigation[1]));
  if (page)
    return { kind: "navigate", view: page === "conversations" ? "chat" : page };

  const language =
    /^(?:speak (?:in )?|(?:switch|change)(?: the language)? to |set (?:the )?language to )(.+)$/u.exec(
      control,
    );
  if (language) {
    const selected = languageNames.get(language[1]);
    if (selected)
      return { kind: "local", action: "language", language: selected };
    return {
      kind: "clarify",
      message: "Choose Indian English, US English, Hindi, or Telugu.",
    };
  }

  const list = listPattern.exec(
    control.replace(/^(which) of /u, "$1 ").replace(/ are mine$/u, ""),
  );
  const collection = list && collectionNames.get(list[2]);
  if (collection && list) {
    const requested = list[1] ?? list[3] ?? list[4];
    const filter = resolveFilter(requested, collection);
    if (requested && !filter)
      return {
        kind: "clarify",
        message: `That status is unavailable for ${collection}. Try “List my ${collection}.”`,
      };
    return {
      kind: "read",
      collection,
      ...(filter ? { filter } : {}),
      ...(control.startsWith("how many") ? { countOnly: true } : {}),
    };
  }

  const search = searchPattern.exec(
    contentText(original).replace(/[.!?]+$/u, ""),
  );
  const searched = search && collectionNames.get(search[1].toLowerCase());
  if (search && searched) {
    const query = unquote(search[2]);
    if (query && query.length <= 120)
      return { kind: "read", collection: searched, query };
    return {
      kind: "clarify",
      message: "Give a search phrase up to 120 characters.",
    };
  }

  const preview = parsePreview(
    contentText(original.replace(/^(?:actually|instead)[, ]+/iu, "")).replace(
      /^(.*\b(?:task|goal|note|reminder))[.!?]+$/iu,
      "$1",
    ),
    now,
  );
  if (preview) return preview;

  if (
    /^(?:can|could|would) you (?:please )?(?:add|create|make|save|set|schedule|remind)\b/u.test(
      control,
    )
  ) {
    return routeVoiceTranscript(
      contentText(original).replace(
        /^(?:can|could|would) you (?:please )?/iu,
        "",
      ),
      now,
    );
  }
  if (
    /^(?:(?:can|could|would) you (?:please )?)?(?:add|create|make|save|set|schedule|remind|delete|remove|archive|clear|complete|update|edit|change|rename|mark|move|send|share|publish|cancel|email|forward|pay|confirm)\b/u.test(
      control,
    )
  ) {
    return {
      kind: "unsupported",
      message:
        "Use voice to create a task, goal, note, or reminder. Use the workspace to edit or remove records.",
    };
  }
  return { kind: "ai", text: original };
}

export type VoiceReadItem = {
  id: string;
  label: string;
  status?: string;
  priority?: string;
  date?: string | null;
};

export type VoiceReadResult = {
  summary: string;
  items: VoiceReadItem[];
  total: number;
};

type SearchItem = VoiceReadItem & { searchable?: string | null };

async function ownerRecords(
  collection: VoiceCollection,
  signal?: AbortSignal,
): Promise<SearchItem[]> {
  switch (collection) {
    case "tasks":
      return (await listTasks(undefined, undefined, signal)).map(
        ({ id, title, status, due_at, description, priority }) => ({
          id,
          label: title,
          status,
          priority,
          date: due_at,
          searchable: description,
        }),
      );
    case "goals":
      return (await listGoals(undefined, signal)).map(
        ({ id, title, status, deadline, description }) => ({
          id,
          label: title,
          status,
          date: deadline,
          searchable: description,
        }),
      );
    case "notes":
      return (await listNotes(signal)).map(({ id, title, content }) => ({
        id,
        label: title,
        searchable: content,
      }));
    case "reminders":
      return (await listReminders(undefined, signal)).map(
        ({ id, title, status, remind_at, description }) => ({
          id,
          label: title,
          status,
          date: remind_at,
          searchable: description,
        }),
      );
    case "documents":
      return (await listDocuments(signal)).map(({ id, filename, status }) => ({
        id,
        label: filename,
        status,
      }));
    case "conversations":
      return (await listConversations(signal)).map(({ id, title }) => ({
        id,
        label: title,
      }));
  }
}

function matchesFilter(
  item: VoiceReadItem,
  filter: VoiceFilter,
  now: Date,
): boolean {
  switch (filter) {
    case "open":
      return item.status === "pending" || item.status === "in_progress";
    case "overdue":
      return (
        (item.status === "pending" || item.status === "in_progress") &&
        Boolean(item.date && Date.parse(item.date) < +now)
      );
    case "upcoming":
      return (
        (item.status === "pending" || item.status === "in_progress") &&
        Boolean(item.date && new Date(item.date) > now)
      );
    case "week": {
      if (!item.date) return false;
      const end = new Date(now);
      end.setHours(0, 0, 0, 0);
      end.setDate(end.getDate() + (7 - ((end.getDay() + 6) % 7)));
      const date = new Date(item.date);
      return date >= now && date < end;
    }
    case "today":
      return Boolean(
        item.date && new Date(item.date).toDateString() === now.toDateString(),
      );
    default:
      return item.status === filter;
  }
}

export async function readVoiceCollection(
  route: VoiceRead,
  signal?: AbortSignal,
  now = new Date(),
): Promise<VoiceReadResult> {
  const records = await ownerRecords(route.collection, signal);
  const matches = records.filter((record) => {
    if (route.highPriority && record.priority !== "high") return false;
    if (route.openOnly && !matchesFilter(record, "open", now)) return false;
    if (route.filter && !matchesFilter(record, route.filter, now)) return false;
    if (!route.query) return true;
    const term = route.query.toLowerCase();
    return (
      record.label.toLowerCase().includes(term) ||
      Boolean(record.searchable?.toLowerCase().includes(term))
    );
  });
  const total = matches.length;
  if (route.goalProgress) {
    const counts = ["active", "completed", "paused", "cancelled"].map(
      (status) =>
        `${matches.filter((record) => record.status === status).length} ${status}`,
    );
    return {
      total,
      items: [],
      summary: `Goal statuses: ${counts.join(", ")}.`,
    };
  }
  const category =
    route.filter === "today"
      ? `${route.collection} due today`
      : route.filter === "week"
        ? `${route.collection} due this week`
        : [route.filter, route.collection].filter(Boolean).join(" ");
  const scope = route.query
    ? " matching your search"
    : route.highPriority
      ? " marked high priority"
      : "";
  const items = route.countOnly
    ? []
    : matches
        .slice(0, 10)
        .map(({ id, label, status, date }) => ({ id, label, status, date }));
  let summary = !total
    ? `No ${category}${scope}.`
    : `Found ${total} ${category}${scope}.`;
  if (items.length)
    summary += ` ${items
      .slice(0, 3)
      .map((item) => item.label.slice(0, 120))
      .join(", ")}.`;
  return { summary, items, total };
}
