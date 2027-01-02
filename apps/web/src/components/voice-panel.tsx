"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ApiFailure } from "@/lib/api";
import { voiceApi, type VoiceConfig } from "@/lib/voice/api";
import type { VoiceNavigate } from "@/lib/voice/use-workspace-voice";
import { languages, useVoiceSession } from "@/lib/voice/use-voice-session";
import { diagnosticsAvailable } from "@/lib/voice/diagnostics";
import { VoiceDiagnostics } from "./voice-diagnostics";
import { VoiceProductivity } from "./voice-productivity";
import { chooseVoice } from "@/lib/voice/playback";
import { voiceControl } from "@/lib/voice/workspace-capabilities";
import type { VoiceView } from "@/lib/voice/routing";
import styles from "./voice-assistant.module.css";

type Props = {
  close: () => void;
  navigate: VoiceNavigate;
  changed: () => void;
  activeSection: VoiceView;
  initialDraft?: string;
  localOnly?: boolean;
};

const labels = {
  idle: "Ready",
  requesting: "Requesting microphone access",
  listening: "Listening",
  userSpeaking: "Listening to you",
  transcribing: "Transcribing",
  thinking: "Thinking",
  executing: "Working with your workspace",
  confirmation: "Waiting for confirmation",
  speaking: "Speaking",
  interrupted: "Stopped",
  error: "Needs attention",
};

export function VoicePanel(props: Props) {
  const [config, setConfig] = useState<VoiceConfig | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  useEffect(() => {
    const controller = new AbortController();
    voiceApi
      .config(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.enabled)
          setConfig(
            props.localOnly
              ? {
                  ...result,
                  reply_available: false,
                  transcription_available: false,
                  intent_resolution_available: false,
                }
              : result,
          );
        else setError("Voice is disabled for this workspace.");
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof ApiFailure
              ? cause.message
              : "Voice could not connect. Try again.",
          );
      });
    return () => controller.abort();
  }, [attempt, props.localOnly]);

  if (config) return <VoiceConversation {...props} config={config} />;
  return (
    <section
      id="ori-voice-panel"
      className={styles.panel}
      aria-labelledby="ori-voice-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") props.close();
      }}
    >
      <header className={styles.header}>
        <h2 id="ori-voice-title" tabIndex={-1} ref={title}>
          Ori Voice
        </h2>
        <button type="button" onClick={props.close}>
          Close
        </button>
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <p role="status">Connecting to your workspace…</p>
      )}
      {error && (
        <button
          type="button"
          onClick={() => {
            setError("");
            setAttempt((old) => old + 1);
          }}
        >
          Try again
        </button>
      )}
    </section>
  );
}

function VoiceConversation({
  config,
  close,
  navigate,
  changed,
  activeSection,
  initialDraft,
}: Props & { config: VoiceConfig }) {
  const session = useVoiceSession(config, navigate, changed, activeSection);
  const [full, setFull] = useState(false);
  const [draft, setDraft] = useState(initialDraft ?? "");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const transcript = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const total =
    session.metrics.local + session.metrics.direct + session.metrics.ai;
  const listening =
    session.phase === "listening" || session.phase === "userSpeaking";
  const processing = [
    "transcribing",
    "thinking",
    "executing",
    "requesting",
  ].includes(session.phase);
  const cloudAvailable =
    config.transcription_available && session.speech.supportsRecording();
  const showRecordingFallback = cloudAvailable && session.browserNeedsFallback;
  const cloudRecording = listening && session.cloudCapture;
  const cloudButton = cloudAvailable && (
    <button
      {...voiceControl("voice.audio")}
      className={styles.cloud}
      type="button"
      disabled={processing || listening || session.muted}
      onClick={() => void session.listen(true, close)}
    >
      Record and send audio to Groq
    </button>
  );

  useEffect(() => {
    heading.current?.focus();
    const update = () => setVoices(session.speech.voices());
    update();
    return session.speech.onVoicesChanged(update);
  }, [session.speech]);

  useEffect(() => {
    if (transcript.current)
      transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [session.lines, session.interim, session.replyDraft]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim()) return;
    setDraft("");
    void session.submit(draft, close);
  }

  const commandInput = (
    <form className={styles.composer} onSubmit={submit}>
      <input
        ref={composer}
        aria-label="Type a voice message"
        placeholder="Type a message…"
        value={draft}
        maxLength={2000}
        onChange={(event) => setDraft(event.target.value)}
      />
      <button
        type="submit"
        aria-label="Send voice message"
        disabled={!draft.trim() || processing}
      >
        Send
      </button>
    </form>
  );
  const talkButton = listening ? (
    <button type="button" onClick={() => session.speech.finishListening()}>
      Done listening
    </button>
  ) : (
    <button
      type="button"
      disabled={
        session.muted || processing || !session.speech.supportsRecognition()
      }
      onClick={() => void session.listen(false, close)}
    >
      Talk
    </button>
  );
  const markers = session.workspace.markers.length > 0 && (
    <div aria-hidden="true" data-voice-markers className={styles.numberOverlay}>
      {session.workspace.markers.map(({ number, x, y }) => (
        <span
          key={number}
          style={{ left: x, top: y }}
          data-voice-number={number}
        >
          {number}
        </span>
      ))}
    </div>
  );
  const workspaceStatus = (
    <>
      {session.planSummary.length > 0 && (
        <section className={styles.preview} aria-label="Proposed voice plan">
          <h3>Proposed plan</h3>
          <ol>
            {session.planSummary.map((step, index) => (
              <li key={index}>
                {step}{" "}
                <button
                  type="button"
                  disabled={processing}
                  onClick={() =>
                    void session.submit("Remove step " + (index + 1), close)
                  }
                >
                  Remove step {index + 1}
                </button>
              </li>
            ))}
          </ol>
          <div className={styles.controls}>
            <button
              type="button"
              disabled={processing}
              onClick={() => void session.submit("confirm action", close)}
            >
              Confirm plan
            </button>
            <button
              type="button"
              disabled={processing}
              onClick={() => void session.submit("cancel action", close)}
            >
              Cancel plan
            </button>
          </div>
        </section>
      )}
      {session.workspace.dictating && (
        <p role="status">
          Dictating into {session.workspace.dictating}. Say finish dictation to
          stop.
        </p>
      )}
      {session.workspace.confirmation && (
        <p role="status">
          Confirm {session.workspace.confirmation} or cancel the action.
        </p>
      )}
    </>
  );
  const numberToggle = config.local_commands_enabled && (
    <button
      type="button"
      aria-pressed={session.workspace.numbering}
      onClick={() =>
        session.workspace.execute({
          id: "numbers",
          show: !session.workspace.numbering,
        })
      }
    >
      {session.workspace.numbering ? "Hide numbers" : "Show numbers"}
    </button>
  );

  if (session.workspace.dialog) {
    return createPortal(
      <section
        id="ori-voice-panel"
        className={styles.dialogVoice}
        aria-label="Ori Voice"
      >
        <p role="status">
          {session.fault ||
            session.lines.at(-1)?.text ||
            "Voice commands for this dialog"}
        </p>
        {workspaceStatus}
        {commandInput}
        <div className={styles.controls}>
          {talkButton}
          {numberToggle}
          {cloudButton}
          <button type="button" onClick={close}>
            End voice
          </button>
        </div>
        {cloudRecording && (
          <p>Recording. Microphone level {Math.round(session.level * 100)}%.</p>
        )}
        {markers}
      </section>,
      session.workspace.dialog,
    );
  }

  return (
    <section
      id="ori-voice-panel"
      className={styles.panel}
      data-full={full}
      aria-labelledby="ori-voice-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <header className={styles.header}>
        <h2 id="ori-voice-title" tabIndex={-1} ref={heading}>
          Ori Voice
        </h2>
        <div className={styles.controls}>
          {numberToggle}
          <button
            type="button"
            {...voiceControl("voice.settings")}
            aria-pressed={session.settings}
            onClick={() => session.setSettings(!session.settings)}
          >
            Settings
          </button>
          <button
            type="button"
            {...voiceControl("voice.layout")}
            aria-pressed={full}
            onClick={() => setFull(!full)}
          >
            {full ? "Compact" : "Full screen"}
          </button>
          <button type="button" onClick={close}>
            End
          </button>
        </div>
      </header>
      <div className={styles.hero}>
        <div className={styles.orb} data-active={listening} aria-hidden="true">
          <div
            className={styles.level}
            style={{
              transform: `scaleY(${Math.max(0, Math.min(1, session.level))})`,
            }}
          />
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <rect x="9" y="2" width="6" height="13" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v4M9 22h6" />
          </svg>
        </div>
        <p className={styles.status} role="status">
          {labels[session.phase]}
        </p>
        {session.handsFreeActive && (
          <p className={styles.hint}>Hands-free session active</p>
        )}
        {session.level > 0 && (
          <span className={styles.meter} aria-hidden="true">
            <span
              style={{ transform: `scaleX(${Math.min(1, session.level)})` }}
            />
          </span>
        )}
        <p className={styles.hint}>
          {config.reply_available
            ? "Workspace and optional AI connected"
            : "Workspace connected · AI unavailable"}
        </p>
      </div>
      {session.settings && (
        <div className={styles.settings}>
          <label>
            Language{" "}
            <select
              {...voiceControl("voice.language")}
              value={session.language}
              onChange={(event) =>
                session.setLanguage(
                  event.target.value as VoiceConfig["default_language"],
                )
              }
            >
              {Object.entries(languages).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Playback voice{" "}
            <select
              {...voiceControl("voice.playback")}
              value={session.voiceURI}
              onChange={(event) => session.setVoiceURI(event.target.value)}
            >
              <option value="">Browser default</option>
              {voices.map((voice) => (
                <option key={voice.voiceURI} value={voice.voiceURI}>
                  {voice.name} ({voice.lang})
                </option>
              ))}
            </select>
          </label>
          <label>
            Playback speed{" "}
            <input
              type="range"
              min="0.6"
              max="1.7"
              step="0.05"
              {...voiceControl("voice.rate")}
              value={session.rate}
              onChange={(event) => session.setRate(Number(event.target.value))}
            />
          </label>
          <label>
            Playback pitch{" "}
            <input
              type="range"
              min="0.5"
              max="1.5"
              step="0.05"
              {...voiceControl("voice.pitch")}
              value={session.pitch}
              onChange={(event) => session.setPitch(Number(event.target.value))}
            />
          </label>
          <button
            type="button"
            disabled={processing || listening}
            {...voiceControl("voice.preview")}
            onClick={session.previewVoice}
          >
            Preview playback
          </button>
          {voices.length > 0 && !chooseVoice(voices, session.language) && (
            <p className={styles.hint}>
              No system voice matches this language. Read the translated reply
              or choose another playback voice.
            </p>
          )}
          <label>
            <input
              type="checkbox"
              {...voiceControl("voice.speak")}
              checked={session.speakAnswers}
              onChange={(event) => {
                if (!event.target.checked) session.interrupt();
                session.setSpeakAnswers(event.target.checked);
              }}
            />{" "}
            Speak responses
          </label>
          <label>
            <input
              type="checkbox"
              {...voiceControl("voice.suggestions")}
              checked={session.productivity.suggestions}
              onChange={(event) =>
                session.productivity.setSuggestions(event.target.checked)
              }
            />{" "}
            Enable focus suggestions for this session
          </label>
          {config.continuous_enabled && (
            <label>
              <input
                type="checkbox"
                {...voiceControl("voice.hands_free")}
                checked={session.continuous}
                onChange={(event) => {
                  if (!event.target.checked) session.interrupt();
                  session.setContinuous(event.target.checked);
                }}
              />{" "}
              Hands-free after a Talk press
            </label>
          )}
          {session.bargeInAvailable && (
            <label>
              <input
                type="checkbox"
                {...voiceControl("voice.hands_free")}
                checked={session.bargeIn}
                onChange={(event) => {
                  session.interrupt();
                  session.setBargeIn(event.target.checked);
                }}
              />
              Experimental interruption with headphones. Microphone monitors
              playback locally.
            </label>
          )}
          {diagnosticsAvailable && (
            <label>
              <input
                type="checkbox"
                {...voiceControl("voice.diagnostics")}
                checked={session.diagnostics}
                onChange={(event) =>
                  session.setDiagnostics(event.target.checked)
                }
              />{" "}
              Development diagnostics
            </label>
          )}
          {config.reply_available && (
            <label>
              <input
                type="checkbox"
                {...voiceControl("voice.share")}
                checked={session.shareContext}
                onChange={(event) =>
                  session.setShareContext(event.target.checked)
                }
              />{" "}
              Include selected workspace records in Groq replies
            </label>
          )}
        </div>
      )}
      {diagnosticsAvailable && session.diagnostics && (
        <VoiceDiagnostics
          trace={session.trace}
          interim={session.interim}
          language={session.language}
          recordingLevel={cloudRecording ? session.level : undefined}
          recognition={session.speech.supportsRecognition()}
        />
      )}
      <div
        className={styles.transcript}
        ref={transcript}
        role="log"
        aria-label="Voice conversation"
        tabIndex={0}
      >
        {session.lines.length === 0 && !session.interim && (
          <p className={styles.hint}>
            Try “show my open tasks” or “create a task called Review slides”.
          </p>
        )}
        {session.lines.map((line) => (
          <p key={line.id} className={styles.line} data-role={line.role}>
            <span className="sr-only">
              {line.role === "assistant" ? "Ori: " : "You: "}
            </span>
            {line.text}
          </p>
        ))}
        {session.interim && <p className={styles.hint}>{session.interim}</p>}
        {session.replyDraft && (
          <p className={styles.line} aria-live="off">
            {session.replyDraft}
          </p>
        )}
      </div>
      {session.fault && (
        <p className={styles.fault} role="alert">
          {session.fault}
        </p>
      )}
      {showRecordingFallback && (
        <div
          className={styles.preview}
          role="group"
          aria-label="Microphone recovery"
        >
          <p className={styles.hint}>
            Try recording here. When you finish, the recording goes to Groq for
            transcription.
          </p>
          {cloudButton}
        </div>
      )}
      {session.pending && (
        <div className={styles.preview} aria-label="Action preview">
          <strong>Create {session.pending.kind}</strong>
          <div>{session.pending.title}</div>
          {session.pending.content && <div>{session.pending.content}</div>}
          {session.pending.description && (
            <div>{session.pending.description}</div>
          )}
          {session.pending.when && (
            <time dateTime={session.pending.when}>
              {new Date(session.pending.when).toLocaleString()}
            </time>
          )}
          <div className={styles.controls}>
            <button
              type="button"
              disabled={processing}
              onClick={() => void session.submit("confirm action", close)}
            >
              Confirm
            </button>
            <button
              type="button"
              disabled={processing}
              onClick={() => void session.submit("cancel action", close)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {workspaceStatus}
      {commandInput}
      {config.local_commands_enabled && (
        <>
          <div
            className={styles.controls}
            role="group"
            aria-label="Workspace tools"
          >
            <button
              {...voiceControl("productivity.plan")}
              type="button"
              disabled={processing}
              onClick={() => void session.submit("Plan my day", close)}
            >
              Plan my day
            </button>
            <button
              {...voiceControl("productivity.search")}
              type="button"
              disabled={processing}
              onClick={() => {
                setDraft("Search my workspace for ");
                composer.current?.focus();
              }}
            >
              Search
            </button>
            <button
              {...voiceControl("productivity.shortcuts")}
              type="button"
              disabled={processing}
              onClick={() => void session.submit("Show shortcuts", close)}
            >
              Shortcuts
            </button>
            <button
              {...voiceControl("productivity.history")}
              type="button"
              disabled={processing}
              onClick={() => void session.submit("Show voice activity", close)}
            >
              Activity
            </button>
            {session.productivity.suggestions && (
              <button
                {...voiceControl("productivity.focus")}
                type="button"
                disabled={processing}
                onClick={() =>
                  void session.submit("What should I focus on?", close)
                }
              >
                Focus suggestions
              </button>
            )}
          </div>
          <VoiceProductivity
            productivity={session.productivity}
            busy={processing}
            submit={(command) => void session.submit(command, close)}
          />
        </>
      )}
      <div className={styles.controls}>
        {talkButton}
        <button
          type="button"
          aria-pressed={session.muted}
          onClick={session.mute}
        >
          {session.muted ? "Unmute mic" : "Mute mic"}
        </button>
        <button
          type="button"
          disabled={
            (session.phase === "idle" && !session.handsFreeActive) ||
            session.phase === "executing"
          }
          onClick={session.interrupt}
        >
          {session.handsFreeActive ? "Stop hands-free" : "Interrupt"}
        </button>
        <button
          type="button"
          disabled={!session.lines.length || processing}
          onClick={() => void session.submit("repeat that", close)}
        >
          Replay
        </button>
        <button
          type="button"
          disabled={processing}
          onClick={() => void session.submit("clear conversation", close)}
        >
          Clear
        </button>
      </div>
      {cloudRecording && (
        <p className={styles.hint}>
          Recording · microphone level {Math.round(session.level * 100)}%. Click
          Done listening to send.
        </p>
      )}
      {!showRecordingFallback && cloudButton}
      <p className={styles.hint}>
        Browser speech may use a browser service.
        {config.transcription_available &&
          " Cloud recording sends audio to Groq."}
        {config.reply_available &&
          " AI replies send the prompt and recent AI turns to Groq."}
        {config.intent_resolution_available &&
          " Unclear workspace requests may be sent to Groq for intent resolution."}
      </p>
      {!session.speech.supportsRecognition() && (
        <p className={styles.hint}>
          Browser speech recognition is unavailable. You can type below the
          transcript.
        </p>
      )}
      {total > 0 && (
        <details className={styles.metrics}>
          <summary {...voiceControl("voice.activity")}>
            Session activity
          </summary>
          <p>
            {total} requests ({session.metrics.local} local,{" "}
            {session.metrics.direct} workspace, {session.metrics.ai} AI)
          </p>
          <p>
            {session.metrics.local + session.metrics.direct} routed without AI ·{" "}
            {Math.round(session.metrics.ms / total)} ms average
          </p>
        </details>
      )}
      {markers}
    </section>
  );
}
