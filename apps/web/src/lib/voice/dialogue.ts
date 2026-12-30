import type { VoicePreview as Receipt } from "./api";
import type { ActionDraft, VoiceRead, VoiceRoute } from "./routing";
import { correctVoiceWhen } from "./schedule";
import { dictatedNote } from "./routing";

const dateQuestion =
  "When is it due? Say tomorrow evening, Friday at 6 pm, or no deadline.";
const reminderQuestion =
  "When should I remind you? For example, tomorrow at 9 am.";

type Turn = { route: VoiceRoute; invalidate?: boolean };

function ask(draft: ActionDraft, message: string): Turn {
  return { route: { kind: "clarify", message, draft } };
}

function withTime(draft: ActionDraft, when?: string): Turn {
  const { title, action, content } = draft;
  if (!title)
    return ask(
      { ...draft, need: "title", when },
      `What would you like to call the ${action}?`,
    );
  if (action === "note")
    return content
      ? { route: { kind: "preview", action, title, content } }
      : ask({ ...draft, need: "content" }, "What should the note say?");
  if (action === "reminder")
    return when
      ? { route: { kind: "preview", action, title, when } }
      : ask({ ...draft, need: "when" }, reminderQuestion);
  return { route: { kind: "preview", action, title, when } };
}

/** Resolve only explicit references and the field pending in this panel. API validation is unchanged. */
export function continueVoiceTurn(
  input: string,
  routed: VoiceRoute,
  draft: ActionDraft | null,
  pending: Receipt | null,
  lastRead: VoiceRead | null,
  now: Date,
  lastTaskIds: readonly string[] = [],
): Turn {
  const text = input.trim().replace(/[.!?।]+$/u, "");
  if (
    pending?.when &&
    /^(?:when is it due|when is that scheduled|what time is it)$/iu.test(text)
  ) {
    const when = new Date(pending.when).toLocaleString(undefined, {
      dateStyle: "full",
      timeStyle: "short",
    });
    return {
      route: {
        kind: "clarify",
        message: `The pending ${pending.kind} is scheduled for ${when}.`,
      },
    };
  }
  if (
    pending &&
    /^(?:actually[, ]+)?(?:make it|move it to|change (?:it|the time) to)\s+\S/iu.test(
      text,
    )
  ) {
    if (pending.kind === "note")
      return {
        route: {
          kind: "clarify",
          message: "Say ‘create a note’ to replace this note preview.",
        },
      };
    const value = text.replace(
      /^(?:actually[, ]+)?(?:make it|move it to|change (?:it|the time) to)\s+/iu,
      "",
    );
    const replacement: ActionDraft = {
      action: pending.kind,
      title: pending.title,
      need: "when",
      referenceWhen: pending.when ?? undefined,
    };
    const when = correctVoiceWhen(value, now, replacement.referenceWhen);
    return {
      ...(when
        ? withTime(replacement, when)
        : ask(
            replacement,
            pending.kind === "reminder" ? reminderQuestion : dateQuestion,
          )),
      invalidate: true,
    };
  }
  const bareTitle =
    draft?.need === "title" &&
    routed.kind === "unsupported" &&
    /^complete (?:my|the|a) (?!tasks?\b)/iu.test(text);
  if (routed.kind !== "ai" && !bareTitle) return { route: routed };
  if (draft) {
    if (draft.need === "when") {
      const when = correctVoiceWhen(text, now, draft.referenceWhen);
      if (when) return withTime(draft, when);
      if (
        draft.action !== "reminder" &&
        /^(?:no deadline|no due date|skip|anytime)$/iu.test(text)
      )
        return withTime(draft);
      return ask(
        draft,
        draft.action === "reminder" ? reminderQuestion : dateQuestion,
      );
    }
    if (draft.need === "content") {
      const content = input.trim();
      return content.length <= 2000
        ? withTime({ ...draft, content })
        : ask(draft, "Keep the note under 2,000 characters.");
    }
    if (
      draft.action === "note" &&
      ((/\s/u.test(text) && /[.!?।]$/u.test(input.trim())) ||
        text.split(/\s+/u).length >= 8)
    ) {
      return { route: dictatedNote(input.trim()) };
    }
    if (text.length > 200)
      return ask(
        draft,
        `Give the ${draft.action} a title up to 200 characters.`,
      );
    const next = { ...draft, title: text };
    if (!next.when && (draft.action === "task" || draft.action === "goal"))
      return ask({ ...next, need: "when" }, dateQuestion);
    return withTime(next, next.when);
  }
  const referenced =
    /^(?:tell me (?:more )?about|show (?:me )?(?:details (?:about|for) )?) (?:the )?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d{1,2})(?: (?:one|task))?$/iu.exec(
      text,
    );
  if (referenced) {
    const order = [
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
    const value = referenced[1].toLowerCase();
    const index = /^\d+$/u.test(value)
      ? Number(value) - 1
      : order.indexOf(value);
    const id =
      lastRead?.collection === "tasks" ? lastTaskIds[index] : undefined;
    return id
      ? { route: { kind: "detail", collection: "tasks", id } }
      : {
          route: {
            kind: "clarify",
            message:
              "Which task? Show your pending tasks first, then ask for a number shown in the list.",
          },
        };
  }
  if (lastRead) {
    if (/^(?:and |just )?(?:how many|how many of those)$/iu.test(text))
      return { route: { ...lastRead, countOnly: true } };
    if (
      /^(?:and |what about )today$/iu.test(text) &&
      ["tasks", "goals", "reminders"].includes(lastRead.collection)
    ) {
      return { route: { ...lastRead, filter: "today", countOnly: false } };
    }
  }
  return { route: routed };
}
