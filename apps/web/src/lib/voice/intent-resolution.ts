import type { VoiceIntentResolution } from "./api";
import { isOutsideWorkspace, spokenCommand } from "./command-text";
import type { ProductivityIntent } from "./productivity-intent";
import type { VoiceRoute, VoiceView } from "./routing";

const sections: ReadonlySet<string> = new Set<VoiceView>([
  "chat",
  "documents",
  "tasks",
  "goals",
  "notes",
  "reminders",
]);

export const workspaceClarification =
  "Which workspace section or topic do you want to use?";

/** Reserve provider resolution for unclear workspace reads. Mutations stay local. */
export function shouldResolveWorkspaceIntent(input: string) {
  const command = spokenCommand(input).toLowerCase();
  return (
    input.length <= 400 &&
    !isOutsideWorkspace(input) &&
    /(?:\b(?:tasks?|notes?|workspace|reminders?|goals?|documents?)\b|नोट्स|నోట్స్)/u.test(
      command,
    ) &&
    !/\b(?:create|add|delete|remove|send|share|cancel|confirm|update|edit|move|reschedule|rename|save|mark|complete|execute|run|forget|undo|password|credentials|key)\b/u.test(
      command,
    )
  );
}

export function interpretWorkspaceResolution(
  proposal: VoiceIntentResolution,
  transcript: string,
): { route?: VoiceRoute; intent?: ProductivityIntent } {
  const {
    capability,
    section,
    topic,
    requires_clarification,
    missing_information,
  } = proposal;
  const clarify = (message = workspaceClarification) => ({
    route: { kind: "clarify" as const, message },
  });
  if (requires_clarification || capability === "clarify") {
    if (missing_information === "topic")
      return clarify("What topic should I use?");
    if (missing_information === "section")
      return clarify("Which workspace section should I open?");
    return clarify();
  }
  switch (capability) {
    case "open_section":
      return section && sections.has(section)
        ? { route: { kind: "navigate", view: section } }
        : clarify();
    case "open_tasks":
      return { route: { kind: "read", collection: "tasks", filter: "open" } };
    case "today_tasks":
      return {
        route: {
          kind: "read",
          collection: "tasks",
          filter: "today",
          openOnly: true,
        },
      };
    case "find_notes":
    case "summarize_notes":
    case "prepare": {
      if (
        !topic ||
        topic.length > 120 ||
        !transcript
          .normalize("NFC")
          .toLowerCase()
          .includes(topic.normalize("NFC").toLowerCase())
      )
        return clarify("What topic should I use?");
      if (capability === "prepare")
        return { intent: { intent: "preparation", target: topic } };
      return {
        intent: {
          intent: "search",
          target: topic,
          scope: "notes",
          summary: capability === "summarize_notes",
        },
      };
    }
    case "unsupported":
      return {
        route: {
          kind: "unsupported",
          message:
            "I can help with supported actions in your workspace. Name a section or topic to continue.",
        },
      };
    default:
      return clarify();
  }
}
