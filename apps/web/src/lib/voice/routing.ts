import {
  listConversations,
  listDocuments,
  listGoals,
  listNotes,
  listReminders,
  listTasks,
} from "@/lib/api";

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
  | "mute"
  | "unmute";
type VoiceFilter =
  | "open"
  | "completed"
  | "active"
  | "upcoming"
  | "today"
  | "ready"
  | "processing"
  | "failed";

export type VoiceRead = {
  kind: "read";
  collection: VoiceCollection;
  filter?: VoiceFilter;
  query?: string;
  countOnly?: boolean;
};

export type VoicePreview = { kind: "preview"; title: string } & (
  | { action: "task" | "goal"; when?: string }
  | { action: "note"; content: string }
  | { action: "reminder"; when: string }
);

export type VoiceRoute =
  | { kind: "empty" }
  | { kind: "local"; action: VoiceLocalAction }
  | { kind: "local"; action: "language"; language: VoiceLanguage }
  | { kind: "navigate"; view: VoiceView }
  | VoiceRead
  | VoicePreview
  | { kind: "clarify" | "unsupported"; message: string }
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
  [/^(?:stop speaking|stop talking|interrupt|be quiet)$/u, "stopSpeaking"],
  [
    /^(?:repeat that|repeat|say that again|replay(?: the response)?)$/u,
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
  [/^(?:confirm (?:this |the )?action|yes confirm)$/u, "confirm"],
  [/^(?:cancel(?: (?:this|the) action| action)?|no|never mind)$/u, "cancel"],
  [/^mute(?: (?:the )?(?:mic|microphone))?$/u, "mute"],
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
  ["todos", "tasks"],
  ["goals", "goals"],
  ["notes", "notes"],
  ["reminders", "reminders"],
]);
const collections =
  "conversations|chats|documents|files|uploads|tasks|to dos|todos|goals|notes|reminders";
const filterChoices: Record<VoiceCollection, readonly VoiceFilter[]> = {
  conversations: [],
  documents: ["ready", "processing", "failed"],
  tasks: ["open", "completed", "today"],
  goals: ["active", "completed", "today"],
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
  `^(?:open|go to|take me to|switch to) (?:the |my )?(chat|${collections})(?: (?:page|tab|workspace))?$`,
  "u",
);

function controlText(value: string) {
  return value
    .toLowerCase()
    .replace(/[“”]/gu, '"')
    .replace(/[’]/gu, "'")
    .replace(/^(?:hey[, ]+)?ori[, ]+/u, "")
    .replace(/^please[, ]+/u, "")
    .replace(/[.!?।]+$/u, "")
    .replace(/,?\s+please$/u, "")
    .trim();
}

function contentText(value: string) {
  return value
    .replace(/^(?:hey[, ]+)?ori[, ]+/iu, "")
    .replace(/^please[, ]+/iu, "")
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

const hourWords = [
  "",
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
];

function parseWhen(value: string, now: Date): string | undefined {
  const iso =
    /^(\d{4})-(\d{2})-(\d{2})t(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:z|[+-](?:0\d|1[0-4]):[0-5]\d)$/iu.exec(
      value,
    );
  if (iso) {
    const [, year, month, day] = iso;
    const check = new Date(`${year}-${month}-${day}T00:00:00Z`);
    const date = new Date(value.toUpperCase());
    if (
      Number.isFinite(+date) &&
      check.getUTCDate() === Number(day) &&
      date > now
    ) {
      return date.toISOString();
    }
    return undefined;
  }
  const relative =
    /^(today|tomorrow)(?: at)? (?:(noon|midnight)|(\d{1,2}|[a-z]+)(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?)$/iu.exec(
      value,
    );
  if (!relative) return undefined;
  const [, day, special, hour, minute, meridiem] = relative;
  let hours = special
    ? special.toLowerCase() === "noon"
      ? 12
      : 0
    : /^\d+$/u.test(hour)
      ? Number(hour)
      : hourWords.indexOf(hour.toLowerCase());
  if (meridiem) {
    if (hours < 1 || hours > 12) return undefined;
    hours = (hours % 12) + (meridiem.toLowerCase().startsWith("p") ? 12 : 0);
  }
  if (hours < 0 || hours > 23) return undefined;
  const date = new Date(now);
  date.setDate(date.getDate() + (day.toLowerCase() === "tomorrow" ? 1 : 0));
  date.setHours(hours, Number(minute ?? 0), 0, 0);
  return date.getHours() === hours && date > now
    ? date.toISOString()
    : undefined;
}

const dateHelp =
  "Give a future time, like tomorrow at 6 pm or an ISO date and time with a timezone.";

function parsePreview(value: string, now: Date): VoiceRoute | undefined {
  const reminder =
    /^(?:remind me to |(?:set|schedule|add|create) (?:a )?reminder(?: called| named| to)?(?:\s+|$))(.*)$/iu.exec(
      value,
    );
  const create =
    /^(?:add|create|make|save) (?:a |new |a new )?(task|goal|note)(?: called| named| titled)?(?:\s+|$)(.*)$/iu.exec(
      value,
    );
  if (!reminder && !create) return undefined;
  const action = reminder ? "reminder" : create?.[1].toLowerCase();
  const input = reminder ? reminder[1] : (create?.[2] ?? "");
  const body = input
    .replace(/[!?]+$/u, "")
    .replace(/\s+please\.?$/iu, "")
    .trim();
  if (action === "note") {
    const note =
      /^(.+?)\s+(?:with content|with the text|saying):?\s+(.+)$/iu.exec(body);
    if (!note)
      return {
        kind: "clarify",
        message:
          "Give a title and the note text. Say “Create a note called Review with content Add a summary.”",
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

  const timedBody =
    /^(.*?)(?:(?:\s+(?:due|by|at|on|for))?\s+)((?:today|tomorrow)\b.*|\d{4}-\d{2}-\d{2}t.*)$/iu.exec(
      body,
    );
  const title = unquote((timedBody?.[1] ?? body).replace(/\.$/u, ""));
  if (!title || title.length > 200)
    return {
      kind: "clarify",
      message: "Give the record a title up to 200 characters.",
    };
  if (
    !timedBody &&
    (action === "reminder" || /\s(?:due|by)\s/u.test(body.toLowerCase()))
  ) {
    return { kind: "clarify", message: dateHelp };
  }
  const when = timedBody
    ? parseWhen(timedBody[2].replace(/\.$/u, ""), now)
    : undefined;
  if (timedBody && !when) return { kind: "clarify", message: dateHelp };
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
  const control = controlText(original);
  if (!control) return { kind: "empty" };
  if (original.length > 2000)
    return {
      kind: "clarify",
      message: "Please keep the request under 2,000 characters.",
    };
  const local = localCommands.find(([pattern]) => pattern.test(control));
  if (local) return { kind: "local", action: local[1] };

  const navigation = navigationPattern.exec(control);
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

  const list = listPattern.exec(control);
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
    contentText(original.replace(/^(?:actually|instead)[, ]+/iu, "")),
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
    /^(?:(?:can|could|would) you (?:please )?)?(?:add|create|make|save|set|schedule|remind|delete|remove|archive|clear|complete|update|edit|change|rename|mark|move|send|share|publish|cancel)\b/u.test(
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
        ({ id, title, status, due_at, description }) => ({
          id,
          label: title,
          status,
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
    case "upcoming":
      return (
        item.status === "pending" &&
        Boolean(item.date && new Date(item.date) > now)
      );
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
    if (route.filter && !matchesFilter(record, route.filter, now)) return false;
    if (!route.query) return true;
    const term = route.query.toLowerCase();
    return (
      record.label.toLowerCase().includes(term) ||
      Boolean(record.searchable?.toLowerCase().includes(term))
    );
  });
  const total = matches.length;
  const category =
    route.filter === "today"
      ? `${route.collection} due today`
      : [route.filter, route.collection].filter(Boolean).join(" ");
  const scope = route.query ? " matching your search" : "";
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
