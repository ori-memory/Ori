"use client";

import { useState, type FormEvent } from "react";
import { scheduleAsText, shortClock } from "@/lib/voice/day-schedule";
import {
  shortcutActions,
  type VoiceShortcut,
  type useProductivity,
} from "@/lib/voice/use-productivity";
import {
  hasWorkspaceConfirmation,
  voiceControl,
} from "@/lib/voice/workspace-capabilities";
import styles from "./voice-assistant.module.css";

type Productivity = ReturnType<typeof useProductivity>;
type Submit = (command: string) => void;

const sectionNames = {
  chat: "Conversations",
  notes: "Notes",
  tasks: "Tasks",
  goals: "Goals",
  documents: "Documents",
  reminders: "Reminders",
};

function ShortcutEditor({
  productivity,
  submit,
  busy,
}: {
  productivity: Productivity;
  submit: Submit;
  busy: boolean;
}) {
  const [editing, setEditing] = useState<VoiceShortcut | null>(null);
  const [name, setName] = useState("");
  const [action, setAction] = useState<VoiceShortcut["action"]>("tasks");
  const [persist, setPersist] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<{
    id: string;
    revision: string;
    expires: number;
  } | null>(null);
  const [error, setError] = useState("");
  const locked = busy || saving;

  function select(item: VoiceShortcut | null) {
    setEditing(item);
    setName(item?.name ?? "");
    setAction(item?.action ?? "tasks");
    setPersist(false);
    setDeleting(null);
    setError("");
  }

  async function apply(operation: () => Promise<string>) {
    setSaving(true);
    setError("");
    try {
      const failed = await operation();
      setError(failed);
      return !failed;
    } finally {
      setSaving(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const saved = await apply(() =>
      productivity.saveShortcut({
        id: editing?.id,
        name,
        action,
        enabled: editing?.enabled ?? true,
        revision: editing?.revision,
        persist,
      }),
    );
    if (saved) select(null);
  }

  return (
    <>
      <form
        className={styles.productivityForm}
        data-voice-edit={editing?.id}
        data-voice-revision={editing?.revision}
        onSubmit={save}
      >
        <label>
          Shortcut name
          <input
            {...voiceControl("form.title")}
            required
            minLength={3}
            maxLength={50}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {!editing && (
          <label>
            <input
              {...voiceControl("shortcut.persist")}
              type="checkbox"
              checked={persist}
              disabled={locked}
              onChange={(event) => setPersist(event.target.checked)}
            />
            Save to my account
          </label>
        )}
        <label>
          Shortcut action
          <select
            {...voiceControl("form.status")}
            value={action}
            onChange={(event) =>
              setAction(event.target.value as VoiceShortcut["action"])
            }
          >
            {Object.entries(shortcutActions).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.controls}>
          <button
            {...voiceControl("form.submit")}
            type="submit"
            disabled={locked}
          >
            {editing ? "Save changes" : "Create shortcut"}
          </button>
          {editing && (
            <button
              {...voiceControl("form.cancel")}
              type="button"
              onClick={() => select(null)}
            >
              Cancel edit
            </button>
          )}
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      <ul className={styles.productivityList}>
        {productivity.shortcuts.map((item) => (
          <li key={item.id} data-voice-revision={item.revision}>
            <strong>{item.name}</strong>
            <p>
              {shortcutActions[item.action]} (
              {item.enabled ? "enabled" : "disabled"},{" "}
              {item.revision ? "account" : "session"})
            </p>
            <div className={styles.controls}>
              <button
                {...voiceControl("shortcut.edit", item.id)}
                type="button"
                disabled={locked}
                onClick={() => select(item)}
                aria-label={"Edit shortcut " + item.name}
              >
                Edit
              </button>
              <button
                {...voiceControl("shortcut.test", item.id)}
                type="button"
                disabled={locked}
                onClick={() => submit("Preview shortcut " + item.name)}
              >
                Test
              </button>
              <button
                {...voiceControl("shortcut.run", item.id)}
                type="button"
                disabled={locked || !item.enabled}
                onClick={() => submit("Run shortcut " + item.name)}
              >
                Run
              </button>
              <button
                {...voiceControl("shortcut.toggle", item.id)}
                type="button"
                disabled={locked}
                onClick={() =>
                  void apply(() =>
                    productivity.saveShortcut({
                      ...item,
                      enabled: !item.enabled,
                    }),
                  )
                }
              >
                {item.enabled ? "Disable" : "Enable"}
              </button>
              <button
                {...voiceControl("shortcut.delete", item.id)}
                type="button"
                disabled={locked}
                onClick={async (event) => {
                  const confirmed = hasWorkspaceConfirmation(event.nativeEvent);
                  if (
                    item.revision &&
                    !confirmed &&
                    (deleting?.id !== item.id ||
                      deleting.revision !== item.revision ||
                      deleting.expires <= Date.now())
                  ) {
                    setDeleting({
                      id: item.id,
                      revision: item.revision,
                      expires: Date.now() + 120_000,
                    });
                    return;
                  }
                  setDeleting(null);
                  const removed = await apply(() =>
                    productivity.removeShortcut(item),
                  );
                  if (removed && editing?.id === item.id) select(null);
                }}
              >
                {deleting?.id === item.id
                  ? "Confirm delete shortcut"
                  : "Delete shortcut"}
              </button>
              {deleting?.id === item.id && (
                <button
                  {...voiceControl("shortcut.keep", item.id)}
                  type="button"
                  onClick={() => setDeleting(null)}
                >
                  Keep shortcut
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function TimeSetting({
  label,
  initial,
  maximum,
  command,
  busy,
}: {
  label: string;
  initial?: number;
  maximum: number;
  command: (value: string) => void;
  busy: boolean;
}) {
  return (
    <form
      className={styles.timeSetting}
      onSubmit={(event) => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get("minutes");
        if (value) command(String(value));
      }}
    >
      <label>
        {label}
        <input
          name="minutes"
          type="number"
          min={1}
          max={maximum}
          required
          defaultValue={initial}
        />
      </label>
      <button disabled={busy} type="submit">
        Apply
      </button>
    </form>
  );
}

export function VoiceProductivity({
  productivity,
  submit,
  busy,
}: {
  productivity: Productivity;
  submit: Submit;
  busy: boolean;
}) {
  const { view, draft, schedule } = productivity;
  if (!view) return null;
  const title =
    view.kind === "results"
      ? view.title
      : view.kind === "shortcuts"
        ? "Voice shortcuts"
        : view.kind === "history"
          ? "Voice activity"
          : draft?.preparation
            ? "Preparation plan"
            : draft?.recovery
              ? "Recovery plan"
              : "Daily plan";
  return (
    <section className={styles.productivity} aria-label={title}>
      <header>
        <h3>{title}</h3>
        <button
          {...voiceControl("productivity.close")}
          type="button"
          onClick={productivity.hide}
          aria-label={"Close " + title}
        >
          Close
        </button>
      </header>
      {view.kind === "results" && (
        <>
          <p>{view.text}</p>
          <ol className={styles.productivityList}>
            {view.items.map((item, index) => (
              <li key={item.view + item.id}>
                <strong>{item.title}</strong>
                <p>
                  {sectionNames[item.view]}
                  {item.due && " — " + new Date(item.due).toLocaleString()}
                </p>
                {item.detail && <p>{item.detail}</p>}
                <button
                  {...voiceControl("productivity.open", item.id)}
                  type="button"
                  disabled={busy}
                  onClick={() => submit("Open result " + (index + 1))}
                >
                  Open result {index + 1}
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
      {view.kind === "schedule" && draft && schedule && (
        <>
          {draft.preparation && (
            <section aria-label="Preparation sources">
              <h4>{draft.preparation.topic}</h4>
              {draft.preparation.unavailable.length > 0 && (
                <p>
                  Unavailable sources.{" "}
                  {draft.preparation.unavailable.join(", ")}.
                </p>
              )}
              {!draft.preparation.sources.length && (
                <p>No matching records in the available sources.</p>
              )}
              <ol className={styles.productivityList}>
                {draft.preparation.sources.map((item, index) => (
                  <li key={item.view + item.id}>
                    <button
                      {...voiceControl("productivity.open", item.id)}
                      type="button"
                      disabled={busy}
                      onClick={() => submit("Open result " + (index + 1))}
                    >
                      {item.title}
                    </button>
                    <p>
                      {sectionNames[item.view]}
                      {item.detail && " · " + item.detail}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          )}
          <p>
            {draft.accepted
              ? "Accepted in this session."
              : "Set your time and estimates to build a draft."}
          </p>
          <TimeSetting
            key={"budget" + draft.options.budget}
            label="Available minutes"
            maximum={720}
            initial={draft.options.budget}
            busy={busy}
            command={(value) => submit("I have " + value + " minutes")}
          />
          <TimeSetting
            key={"break" + draft.options.pause}
            label="Break minutes"
            maximum={120}
            initial={draft.options.pause}
            busy={busy}
            command={(value) =>
              submit("Set the break to " + value + " minutes")
            }
          />
          {schedule.ranked.length === 0 && <p>No pending tasks to schedule.</p>}
          <ol className={styles.productivityList}>
            {schedule.ranked.map((task, index) => (
              <li key={task.id}>
                <strong>{task.title}</strong>
                <p>
                  {task.priority} priority
                  {task.due_at
                    ? " — due " + new Date(task.due_at).toLocaleString()
                    : ""}
                </p>
                <TimeSetting
                  key={draft.options.estimates[task.id] ?? "new"}
                  label="Estimate in minutes"
                  maximum={720}
                  initial={draft.options.estimates[task.id]}
                  busy={busy}
                  command={(value) =>
                    submit(
                      "Give task " + (index + 1) + " " + value + " minutes",
                    )
                  }
                />
              </li>
            ))}
          </ol>
          {schedule.blocks.length > 0 && (
            <section aria-label="Proposed time blocks">
              <h4>Time blocks</h4>
              <p className={styles.scheduleText}>{scheduleAsText(schedule)}</p>
            </section>
          )}
          {schedule.reminders.length > 0 && (
            <p>
              Existing reminders at{" "}
              {schedule.reminders
                .map((item) => shortClock(Date.parse(item.remind_at)))
                .join(", ")}
              .
            </p>
          )}
          {schedule.waiting.length > 0 && (
            <p>Unscheduled. {schedule.waiting.join(", ")}.</p>
          )}
          {schedule.warnings.map((warning, index) => (
            <p key={index}>{warning}</p>
          ))}
          <div className={styles.controls}>
            <button
              {...voiceControl("productivity.accept")}
              type="button"
              disabled={busy || !schedule.blocks.length}
              onClick={() => submit("Accept the plan")}
            >
              Accept plan
            </button>
            <button
              {...voiceControl("productivity.save")}
              type="button"
              disabled={busy || !draft.accepted}
              onClick={() => submit("Save the plan as a note")}
            >
              Save as a note
            </button>
          </div>
        </>
      )}
      {view.kind === "shortcuts" && (
        <ShortcutEditor
          productivity={productivity}
          submit={submit}
          busy={busy}
        />
      )}
      {view.kind === "history" && (
        <>
          {!productivity.activity.length && <p>No actions in this session.</p>}
          <ol className={styles.productivityList}>
            {productivity.activity
              .slice()
              .reverse()
              .map((entry, index) => (
                <li key={index}>
                  <strong>{entry.request}</strong>
                  <p>{entry.outcome}</p>
                  <small>
                    {entry.capability} ({entry.provider},{" "}
                    {Math.round(entry.elapsed)} ms)
                  </small>
                  {entry.confirmation && (
                    <p>Confirmation {entry.confirmation}</p>
                  )}
                  {entry.recordId && <p>Record {entry.recordId}</p>}
                </li>
              ))}
          </ol>
          <button
            type="button"
            disabled={busy}
            onClick={() => submit("Repeat the previous operation")}
          >
            Repeat last operation
          </button>
        </>
      )}
    </section>
  );
}
