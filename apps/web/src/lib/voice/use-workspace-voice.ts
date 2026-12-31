import { useEffect, useRef, useState } from "react";
import { correctVoiceWhen } from "./schedule";
import type { VoiceView } from "./routing";
import type { WorkspaceReference } from "./workspace-insights";
import {
  confirmedWorkspaceClick,
  getCapability,
  observeVoiceCompletions,
  voiceNumber,
  type WorkspaceCommand,
  type WorkspaceConfirmation,
} from "./workspace-capabilities";

const controlSelector = "[data-voice-control]";
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
export type VoiceNavigate = (
  destination: VoiceView | "back" | "forward",
  conversationId?: string,
) => void;
type Marker = { number: number; x: number; y: number };

function modal() {
  return document.querySelector<HTMLDialogElement>("dialog[open]:modal");
}

function interactionScope() {
  return (
    modal() ??
    document.querySelector<HTMLElement>(
      '#workspace-navigation[aria-modal="true"]',
    )
  );
}

function isAvailable(target: HTMLElement) {
  if (
    !getCapability(target) ||
    target.matches(":disabled, [readonly]") ||
    target.closest(
      '[inert], [hidden], [aria-hidden="true"], [aria-disabled="true"]',
    ) ||
    !target.getClientRects().length
  )
    return false;
  const style = getComputedStyle(target);
  return style.visibility === "visible" && style.display !== "none";
}

function getControls() {
  return Array.from(
    (interactionScope() ?? document).querySelectorAll<HTMLElement>(
      controlSelector,
    ),
  ).filter(isAvailable);
}

function name(target: HTMLElement) {
  const ariaLabel = target.getAttribute("aria-label");
  if (ariaLabel) return ariaLabel;
  if (isField(target)) {
    const element = target.labels?.[0]?.cloneNode(true) as
      HTMLElement | undefined;
    element
      ?.querySelectorAll("input, select, textarea, button")
      .forEach((control) => control.remove());
    const label = element?.textContent?.trim().replace(/\s*\*.*$/u, "");
    if (label) return label;
  }
  return target.textContent?.trim() || getCapability(target)?.[0] || "Control";
}

function isField(target: HTMLElement): target is Field {
  return (
    getCapability(target)?.[2] === "field" &&
    (target instanceof HTMLInputElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement)
  );
}

function normalize(value: string) {
  return value.toLowerCase().trim().replace(/\s+/gu, " ");
}

function findField(controls: HTMLElement[], label: string) {
  const field = normalize(label).replace(/:$/u, "");
  return controls
    .filter(isField)
    .filter(
      (target) =>
        field === normalize(name(target)).replace(/:$/u, "") ||
        field === normalize(getCapability(target)?.[0] ?? "") ||
        field === target.dataset.voiceControl?.split(".")[1] ||
        (/^(?:date|time|deadline|due date|remind at)$/u.test(field) &&
          target.dataset.voiceControl === "form.date"),
    );
}

function setField(target: Field, value: string): string {
  let next = value;
  if (target instanceof HTMLSelectElement) {
    const available = Array.from(target.options).filter(
      (item) => !item.disabled && !item.closest("optgroup[disabled]"),
    );
    const ordinal = normalize(value).replace(/^(?:option|number) /u, "");
    const number = voiceNumber(ordinal);
    const matches = available.filter(
      (item) =>
        normalize(item.textContent ?? "") === normalize(value) ||
        normalize(item.value) === normalize(value),
    );
    const option =
      matches.length === 1
        ? matches[0]
        : number
          ? available[number - 1]
          : undefined;
    if (!option)
      return (
        "Choose one of these options. " +
        available.map((item) => item.textContent).join(", ") +
        "."
      );
    next = option.value;
  }
  if (
    target instanceof HTMLInputElement &&
    target.type === "datetime-local" &&
    value
  ) {
    const previous = new Date(target.value);
    const dayOnly =
      /^(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/iu.test(
        value,
      );
    const clock = !isNaN(+previous)
      ? " at " +
        String(previous.getHours()).padStart(2, "0") +
        ":" +
        String(previous.getMinutes()).padStart(2, "0")
      : null;
    const date = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(value)
      ? new Date(value)
      : new Date(
          correctVoiceWhen(
            dayOnly && clock ? value + clock : value,
            new Date(),
            isNaN(+previous) ? undefined : previous.toISOString(),
          ) ?? "",
        );
    if (isNaN(+date)) return "Give a date and time, such as tomorrow at 6 pm.";
    const local = new Date(+date - date.getTimezoneOffset() * 60_000);
    next = local.toISOString().slice(0, 16);
  }
  if (target instanceof HTMLInputElement && target.type === "range") {
    const number = Number(value);
    if (
      !value ||
      !Number.isFinite(number) ||
      number < Number(target.min) ||
      number > Number(target.max)
    )
      return "Give a value from " + target.min + " to " + target.max + ".";
  }
  if (
    "maxLength" in target &&
    target.maxLength >= 0 &&
    next.length > target.maxLength
  )
    return (
      "Keep " + name(target) + " within " + target.maxLength + " characters."
    );
  const prototype =
    target instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : target instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(target, next);
  target.dispatchEvent(
    new Event(target instanceof HTMLSelectElement ? "change" : "input", {
      bubbles: true,
    }),
  );
  target.focus({ preventScroll: true });
  return value
    ? "Updated " + name(target) + "."
    : "Cleared " + name(target) + ".";
}

function fieldValue(target: Field) {
  return target instanceof HTMLSelectElement
    ? target.selectedOptions[0]?.textContent?.trim() || "blank"
    : target.value || "blank";
}

function fingerprint(target: HTMLElement) {
  const form = target instanceof HTMLButtonElement ? target.form : null;
  return JSON.stringify([
    target.dataset.voiceControl,
    target.dataset.voiceRecord,
    target.closest<HTMLElement>("[data-voice-revision]")?.dataset.voiceRevision,
    form?.dataset.voiceEdit,
    name(target),
    form
      ? Array.from(form.querySelectorAll<HTMLElement>(controlSelector)).flatMap(
          (field) => {
            if (field instanceof HTMLInputElement && field.type === "checkbox")
              return [[field.dataset.voiceControl, field.checked]];
            return isField(field)
              ? [[field.dataset.voiceControl, field.value]]
              : [];
          },
        )
      : [],
  ]);
}

function visiblePosition(target: HTMLElement) {
  const rect = target.getBoundingClientRect();
  const left = Math.max(rect.left, 0);
  const top = Math.max(rect.top, 0);
  const right = Math.min(rect.right, window.innerWidth);
  const bottom = Math.min(rect.bottom, window.innerHeight);
  if (right <= left || bottom <= top) return;
  const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
  if (!hit || !target.contains(hit)) return;
  return { x: Math.max(13, left + 8), y: Math.max(13, top + 8) };
}

export function useWorkspaceVoice(navigate: VoiceNavigate) {
  const [numbering, setNumbering] = useState(false);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [dialog, setDialog] = useState<HTMLElement | null>(null);
  const [dictating, setDictating] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const targets = useRef(new Map<number, HTMLElement>());
  const focused = useRef<Field | null>(null);
  const selectedRecord = useRef<{ id: string; section: string } | null>(null);
  const undo = useRef<{
    record: string;
    id: string;
    previous: string;
    revision?: string;
    restore?: WorkspaceConfirmation["restore"];
  } | null>(null);
  const dictation = useRef<Field | null>(null);
  const pending = useRef<{
    target: HTMLElement;
    fingerprint: string;
    expires: number;
    restore?: WorkspaceConfirmation["restore"];
  } | null>(null);
  const sequence = useRef(0);
  const numberingIds = useRef(new WeakMap<HTMLElement, number>());
  useEffect(
    () =>
      observeVoiceCompletions((result) => {
        const operation = undo.current;
        if (
          operation?.id === result.control &&
          operation.record === result.record &&
          !operation.revision
        ) {
          operation.revision = result.revision;
          operation.restore = result;
        }
      }),
    [],
  );

  function clearConfirmation() {
    pending.current = null;
    setConfirmation("");
  }

  function reset() {
    setNumbering(false);
    clearConfirmation();
    focused.current = null;
    selectedRecord.current = null;
    undo.current = null;
    dictation.current = null;
    setDictating("");
  }

  useEffect(() => {
    let frame = 0;
    function update() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setDialog(interactionScope());
        if (!numbering) return;
        const visible = new Map<number, HTMLElement>();
        const next: Marker[] = [];
        for (const target of getControls()) {
          const risk = getCapability(target)?.[1];
          if (risk === "security" || risk === "browser") continue;
          const position = visiblePosition(target);
          if (!position) continue;
          const number = numberingIds.current.get(target) ?? ++sequence.current;
          numberingIds.current.set(target, number);
          visible.set(number, target);
          next.push({ number, ...position });
        }
        targets.current = visible;
        setMarkers((old) =>
          JSON.stringify(old) === JSON.stringify(next) ? old : next,
        );
      });
    }
    const observer = new MutationObserver((records) => {
      if (
        records.some(
          ({ target }) =>
            !(
              target instanceof Element ? target : target.parentElement
            )?.closest("[data-voice-markers]"),
        )
      )
        update();
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      cancelAnimationFrame(frame);
    };
  }, [numbering]);

  useEffect(() => {
    if (!confirmation) return;
    const timer = window.setTimeout(() => {
      pending.current = null;
      setConfirmation("");
    }, 120_000);
    return () => window.clearTimeout(timer);
  }, [confirmation]);

  useEffect(() => {
    function hide() {
      if (!document.hidden) return;
      pending.current = null;
      dictation.current = null;
      setConfirmation("");
      setDictating("");
      setNumbering(false);
    }
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);

  function remember(record: HTMLElement | null) {
    const id = record?.dataset.voiceResult;
    const section = record
      ?.closest('[role="tabpanel"]')
      ?.getAttribute("aria-labelledby");
    if (id && section) selectedRecord.current = { id, section };
  }

  async function openResult(
    row: WorkspaceReference,
    signal: AbortSignal,
    edit = false,
  ) {
    const active = modal();
    if (active)
      return edit && active.querySelector("form")?.dataset.voiceEdit === row.id;
    navigate(row.view, row.view === "chat" ? row.id : undefined);
    const expires = performance.now() + 2500;
    while (performance.now() < expires) {
      signal.throwIfAborted();
      const tab = document.querySelector<HTMLElement>('main [role="tabpanel"]');
      if (tab?.getAttribute("aria-labelledby") === "tab-" + row.view) {
        if (row.view === "chat" && tab.dataset.voiceConversation === row.id)
          return true;
        const record = Array.from(
          tab.querySelectorAll<HTMLElement>("[data-voice-result]"),
        ).find((item) => item.dataset.voiceResult === row.id);
        if (record?.getClientRects().length) {
          remember(record);
          if (!edit) {
            record.focus();
            return true;
          }
          const editControl = Array.from(
            record.querySelectorAll<HTMLElement>(controlSelector),
          ).find(
            (item) =>
              item.dataset.voiceControl === "task.edit" && isAvailable(item),
          );
          if (!editControl) return false;
          if (!modal()) editControl.click();
          // Wait for the specific owned form, including the native dialog open effect.
          for (let attempt = 0; attempt < 15; attempt++) {
            signal.throwIfAborted();
            if (modal()?.querySelector("form")?.dataset.voiceEdit === row.id)
              return true;
            await new Promise((resolve) => window.setTimeout(resolve, 20));
          }
          return false;
        }
      }
      await new Promise((resolve) => window.setTimeout(resolve, 40));
    }
    return false;
  }

  async function stageDeadline(
    value: string,
    record: string,
    signal: AbortSignal,
  ) {
    const form = modal()?.querySelector("form");
    if (form?.dataset.voiceEdit !== record)
      return "The task edit form changed. Select the task again.";
    const time = new Date(value);
    const local = new Date(+time - time.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 16);
    const set = execute({ id: "set", field: "date", value: local });
    if (!set?.startsWith("Updated "))
      return set ?? "The due-date field is unavailable.";
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
    signal.throwIfAborted();
    const currentField = modal()?.querySelector<HTMLInputElement>(
      '[data-voice-control="form.date"]',
    );
    if (
      currentField?.value !== local ||
      currentField.form !== form ||
      form.dataset.voiceEdit !== record
    )
      return "The edit form changed. Select the task again.";
    const result = execute({ id: "activate", target: "form.submit" });
    return (
      "Previewed the deadline as " +
      time.toLocaleString() +
      ". " +
      (result ?? "The form could not be submitted.")
    );
  }

  function activate(
    target: HTMLElement,
    restore?: WorkspaceConfirmation["restore"],
  ) {
    const risk = getCapability(target)?.[1];
    remember(target.closest<HTMLElement>("[data-voice-result]"));
    if (risk === "browser")
      return (
        "Use the visible " +
        name(target) +
        " control to start this browser action."
      );
    if (risk === "security")
      return "Use the visible " + name(target) + " control directly.";
    if (isField(target)) {
      focused.current = target;
      target.focus();
      return (
        "Focused " + name(target) + ". Say set " + name(target) + " to a value."
      );
    }
    if (risk === "write" || risk === "destructive") {
      const label = restore
        ? "Restore previous status " + restore.status.replaceAll("_", " ")
        : name(target);
      pending.current = {
        target,
        fingerprint: fingerprint(target),
        expires: Date.now() + 120_000,
        restore,
      };
      setConfirmation(label);
      return "Ready to " + label + ". Say confirm action or cancel action.";
    }
    target.focus({ preventScroll: true });
    target.click();
    return "Selected " + name(target) + ".";
  }

  function handleDictation(text: string): string | undefined {
    const target = dictation.current;
    if (!target) return;
    if (/^(?:finish|stop|cancel) dictation[.!]?$/iu.test(text.trim())) {
      dictation.current = null;
      setDictating("");
      return "Dictation ended.";
    }
    if (!getControls().includes(target)) {
      dictation.current = null;
      setDictating("");
      return "The dictation field is no longer available.";
    }
    return setField(
      target,
      [target.value, text.trim()].filter(Boolean).join(" "),
    );
  }

  function execute(command: WorkspaceCommand): string | undefined {
    const controls = getControls();
    const activeDialog = modal();
    const fields = controls
      .filter(isField)
      .filter((target) => !target.closest("#ori-voice-panel") || !activeDialog);
    switch (command.id) {
      case "numbers":
        if (!command.show) targets.current.clear();
        if (command.show && !numbering) {
          numberingIds.current = new WeakMap();
          sequence.current = 0;
        }
        setNumbering(command.show);
        return command.show
          ? "Numbers are on. Say choose number followed by a visible number."
          : "Numbers are off.";
      case "select": {
        const target = targets.current.get(command.number);
        if (
          !numbering &&
          focused.current instanceof HTMLSelectElement &&
          controls.includes(focused.current)
        )
          return setField(focused.current, String(command.number));
        return numbering &&
          target &&
          controls.includes(target) &&
          visiblePosition(target)
          ? activate(target)
          : "That number is unavailable. Say show numbers for the current controls.";
      }
      case "confirm": {
        const action = pending.current;
        if (!action) return;
        clearConfirmation();
        const { target } = action;
        if (
          Date.now() >= action.expires ||
          !controls.includes(target) ||
          fingerprint(target) !== action.fingerprint
        )
          return "That action changed or expired. Select it again.";
        target.focus({ preventScroll: true });
        const id = target.dataset.voiceControl;
        const record = target.dataset.voiceRecord;
        undo.current =
          record && id && ["task.toggle", "goal.toggle"].includes(id)
            ? { record, id, previous: name(target) }
            : null;
        confirmedWorkspaceClick(target, { restore: action.restore });
        return (
          "Submitted " + name(target) + ". Check the workspace for the result."
        );
      }
      case "cancel":
        if (!pending.current) return;
        clearConfirmation();
        return "Workspace action cancelled.";
      case "undo": {
        const operation = undo.current;
        const target =
          operation?.revision &&
          controls.find(
            (item) =>
              item.dataset.voiceRecord === operation.record &&
              item.dataset.voiceControl === operation.id &&
              item.closest<HTMLElement>("[data-voice-revision]")?.dataset
                .voiceRevision === operation.revision &&
              name(item) !== operation.previous,
          );
        return target
          ? activate(target, operation?.restore)
          : "There is no verified completion change to reverse in this view.";
      }
      case "inspect": {
        const title =
          activeDialog?.querySelector("h2")?.textContent ||
          document.querySelector("main h1")?.textContent ||
          "Workspace";
        const names = new Set(
          controls
            .filter((target) => visiblePosition(target))
            .filter(
              (target) =>
                !["browser", "security"].includes(
                  getCapability(target)?.[1] ?? "",
                ),
            )
            .map(name),
        );
        return (
          title +
          ". " +
          Array.from(names).slice(0, 15).join(", ") +
          ". Say show numbers for visible options."
        );
      }
      case "activate": {
        let matches = controls.filter((target) => {
          const id = target.dataset.voiceControl ?? "";
          const label = normalize(name(target));
          return (
            id === command.target ||
            label === command.target ||
            (command.target === "filter " + label &&
              /(?:^|[._])filter$/u.test(id)) ||
            normalize(getCapability(target)?.[0] ?? "") === command.target
          );
        });
        if (
          matches.length > 1 &&
          matches.every((target) =>
            target.dataset.voiceControl?.endsWith(".new"),
          )
        )
          matches = matches.slice(0, 1);
        if (matches.length === 1) return activate(matches[0]);
        if (matches.length > 1)
          return "Several controls match. Say show numbers to distinguish them.";
        return;
      }
      case "history":
        if (activeDialog)
          return "Close the current dialog before changing sections.";
        navigate(command.direction);
        return command.direction === "forward"
          ? "Moved forward if a later section was visited."
          : "Returned to the previous section if available.";
      case "tab": {
        const target = controls.filter(
          (target) => target.dataset.voiceControl === "navigation.section",
        )[command.number - 1];
        return target ? activate(target) : "That workspace tab is unavailable.";
      }
      case "record": {
        const tab = document.querySelector<HTMLElement>(
          'main [role="tabpanel"]',
        );
        if (
          command.collection &&
          tab?.getAttribute("aria-labelledby") !==
            "tab-" +
              (command.collection === "document"
                ? "documents"
                : command.collection + "s") &&
          !(
            command.collection === "task" &&
            tab?.querySelector('[aria-label="Goal tasks list"]')
          )
        )
          return "Open the relevant workspace tab before selecting that result.";
        const records = Array.from(
          tab?.querySelectorAll<HTMLElement>("[data-voice-result]") ?? [],
        );
        const selected = selectedRecord.current;
        const record = command.number
          ? records[command.number - 1]
          : selected?.section === tab?.getAttribute("aria-labelledby")
            ? records.find((item) => item.dataset.voiceResult === selected?.id)
            : undefined;
        if (!record || !tab?.contains(record) || activeDialog)
          return "Select a specific result from the current view first.";
        remember(record);
        const candidates = controls.filter(
          (target) =>
            record.contains(target) &&
            target.dataset.voiceControl?.endsWith(
              command.action === "complete" ? ".toggle" : "." + command.action,
            ),
        );
        const target =
          candidates[0] ??
          (command.action === "open"
            ? controls.find(
                (item) =>
                  record.contains(item) &&
                  item.dataset.voiceControl?.endsWith(".edit"),
              )
            : undefined);
        if (target) return activate(target);
        if (command.action !== "open")
          return "That operation is unavailable for this result.";
        record.focus();
        return (
          record.querySelector("h3, h4")?.textContent ?? "Opened the result."
        );
      }
      case "scroll": {
        const panel =
          activeDialog ??
          document.querySelector<HTMLElement>("main [data-voice-scroll]");
        const target =
          panel && panel.scrollHeight > panel.clientHeight ? panel : window;
        const distance = (panel?.clientHeight ?? window.innerHeight) * 0.75;
        if (command.direction === "top" || command.direction === "bottom")
          target.scrollTo({
            top:
              command.direction === "top"
                ? 0
                : document.documentElement.scrollHeight +
                  (panel?.scrollHeight ?? 0),
          });
        else
          target.scrollBy({
            top: distance * (command.direction === "down" ? 1 : -1),
          });
        return "Scrolled " + command.direction + ".";
      }
      case "set":
      case "dictate": {
        const matches = command.field
          ? findField(fields, command.field)
          : fields.filter(
              (item) =>
                focused.current === item || document.activeElement === item,
            );
        if (matches.length !== 1)
          return (
            "Name one available field. " +
            fields.map(name).slice(0, 12).join(", ") +
            "."
          );
        const target = matches[0];
        if (command.id === "set")
          return setField(
            target,
            command.append
              ? [target.value, command.value].filter(Boolean).join(" ")
              : command.value,
          );
        if (
          target instanceof HTMLSelectElement ||
          (target instanceof HTMLInputElement && target.type !== "text")
        )
          return "Dictation is available for text fields. Use set for this field.";
        dictation.current = target;
        setDictating(name(target));
        return (
          "Dictating into " +
          name(target) +
          ". Say finish dictation to return to commands."
        );
      }
      case "field": {
        const index = fields.findIndex(
          (field) =>
            field === focused.current || field === document.activeElement,
        );
        const next =
          fields[
            index < 0
              ? command.direction === 1
                ? 0
                : fields.length - 1
              : (index + command.direction + fields.length) % fields.length
          ];
        return next ? activate(next) : "There are no available fields here.";
      }
      case "describeForm":
      case "missing": {
        const formFields = fields.filter(
          (target) =>
            target.form && target.dataset.voiceControl?.startsWith("form."),
        );
        if (!formFields.length) return "There is no open workspace form.";
        const problems = formFields.filter(
          (target) =>
            !target.validity.valid || (target.required && !target.value.trim()),
        );
        if (command.id === "missing")
          return problems.length
            ? "Check " +
                problems
                  .map(
                    (target) =>
                      name(target) +
                      " (" +
                      (target.validationMessage || "required") +
                      ")",
                  )
                  .join(", ") +
                "."
            : "The visible fields pass browser validation.";
        return (
          formFields
            .map((target) => name(target) + " is " + fieldValue(target))
            .join(". ") + "."
        );
      }
    }
  }

  return {
    execute,
    openResult,
    stageDeadline,
    handleDictation,
    reset,
    dialog,
    numbering,
    markers: numbering ? markers : [],
    confirmation,
    dictating,
  };
}
