"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { readScreenFrame } from "@/lib/friday/media";
import {
  detectLocalWake,
  installLocalWakeLanguage,
} from "@/lib/friday/local-wake";
import {
  getFridayConfig,
  useFridaySession,
  type FridayConfig,
  type FridayProposal,
} from "@/lib/friday/session";
import { VoiceSpeech } from "@/lib/voice/speech";
import { FridayJobs } from "./friday-jobs";
import styles from "./friday-assistant.module.css";

type LauncherProps = {
  open: boolean;
  hidden: boolean;
  voiceEnabled: boolean;
  toggle: () => void;
  reviewInOri: (command: string) => void;
};

export function FridayAssistant({
  open,
  hidden,
  voiceEnabled,
  toggle,
  reviewInOri,
}: LauncherProps) {
  const [config, setConfig] = useState<FridayConfig>();
  const launcher = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    void getFridayConfig(controller.signal)
      .then(setConfig)
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  if (!config?.enabled) return null;
  function close() {
    toggle();
    requestAnimationFrame(() => launcher.current?.focus());
  }
  return (
    <>
      {open && (
        <FridayPanel
          config={config}
          hidden={hidden}
          voiceEnabled={voiceEnabled}
          close={close}
          reviewInOri={reviewInOri}
        />
      )}
      <button
        type="button"
        ref={launcher}
        className={styles.launcher}
        hidden={hidden}
        aria-controls={open ? "friday-panel" : undefined}
        aria-expanded={open}
        onClick={open ? close : toggle}
      >
        {config.name}
      </button>
    </>
  );
}

function FridayPanel({
  config,
  hidden,
  voiceEnabled,
  close,
  reviewInOri,
}: {
  config: FridayConfig;
  hidden: boolean;
  voiceEnabled: boolean;
  close: () => void;
  reviewInOri: (command: string) => void;
}) {
  const session = useFridaySession();
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [voted, setVoted] = useState<string[]>([]);
  const [screenActive, setScreenActive] = useState(false);
  const [screenSending, setScreenSending] = useState(false);
  const screenTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [attachment, setAttachment] = useState<File>();
  const [wakeArmed, setWakeArmed] = useState(false);
  const [wakeDownloadable, setWakeDownloadable] = useState(false);
  const wakeCheck = useRef<AbortController | null>(null);
  const [wakeSpeech] = useState(() => new VoiceSpeech());
  const screen = useRef<MediaStream | null>(null);
  const screenVersion = useRef(0);
  const video = useRef<HTMLVideoElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const firstProposal = useRef<HTMLElement>(null);
  const firstApproval = session.proposals[0]?.approval_id;
  const ready = session.status === "ready";

  const stopScreen = useCallback(() => {
    screenVersion.current++;
    if (screenTimer.current !== null) clearInterval(screenTimer.current);
    screenTimer.current = null;
    screen.current?.getTracks().forEach((track) => track.stop());
    screen.current = null;
    if (video.current) video.current.srcObject = null;
    setScreenActive(false);
    setScreenSending(false);
  }, []);

  useEffect(() => {
    if (!hidden) title.current?.focus();
  }, [hidden]);

  useEffect(() => {
    return () => {
      stopScreen();
      wakeSpeech.cancel();
      wakeCheck.current?.abort();
    };
  }, [stopScreen, wakeSpeech]);

  const pauseMedia = session.pauseMedia;
  useEffect(() => {
    function handleVisibility() {
      if (document.hidden) {
        stopScreen();
        wakeSpeech.cancel();
        wakeCheck.current?.abort();
        pauseMedia();
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, [pauseMedia, stopScreen, wakeSpeech]);

  useEffect(() => {
    if (!ready) return;
    return () => {
      stopScreen();
      wakeSpeech.cancel();
      wakeCheck.current?.abort();
    };
  }, [ready, stopScreen, wakeSpeech]);

  useEffect(() => {
    if (transcript.current)
      transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [session.lines, session.drafts]);

  useEffect(() => {
    if (firstApproval)
      firstProposal.current?.scrollIntoView?.({ block: "nearest" });
  }, [firstApproval]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (/^(?:friday[, ]+)?stop everything[.!?]*$/iu.test(draft.trim())) {
      session.emergencyStop();
      stopScreen();
      setDraft("");
      return;
    }
    if (draft.trim() && session.text(draft.trim())) setDraft("");
  }

  async function selectScreen() {
    if (screenActive) return stopScreen();
    const version = ++screenVersion.current;
    setNotice("");
    try {
      const trackStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      if (version !== screenVersion.current || !video.current) {
        trackStream.getTracks().forEach((track) => track.stop());
        return;
      }
      screen.current = trackStream;
      video.current.srcObject = trackStream;
      trackStream
        .getVideoTracks()[0]
        ?.addEventListener("ended", stopScreen, { once: true });
      setScreenActive(true);
      await video.current.play();
    } catch {
      if (version === screenVersion.current) {
        stopScreen();
        setNotice("Screen selection closed or is unavailable.");
      }
    }
  }

  function sendScreen() {
    const frame = video.current && readScreenFrame(video.current);
    if (
      frame &&
      session.send({ kind: "screen", jpeg: frame, question: null })
    ) {
      setNotice("Screen snapshot queued for Gemini.");
      stopScreen();
    } else
      setNotice(
        "The screen preview is still loading or Friday is disconnected.",
      );
  }

  function askScreen() {
    const frame = video.current && readScreenFrame(video.current);
    if (
      frame &&
      session.send({
        kind: "screen",
        jpeg: frame,
        question:
          draft.trim().slice(0, 700) ||
          "Explain the visible error or interface and suggest the next step.",
      })
    ) {
      setDraft("");
      setNotice("Screen snapshot and question sent to Gemini.");
      stopScreen();
    } else setNotice("Wait for the screen preview before asking.");
  }

  function shareScreenBriefly() {
    if (screenTimer.current !== null) return;
    setScreenSending(true);
    let sent = 0;
    const publish = () => {
      const frame = video.current && readScreenFrame(video.current);
      if (
        !frame ||
        !session.send({ kind: "screen", jpeg: frame, question: null })
      ) {
        setNotice("Screen sharing ended before all frames were sent.");
        stopScreen();
        return;
      }
      sent += 1;
      if (sent >= 5) {
        setNotice("Five screen frames sent to Gemini. Screen sharing ended.");
        stopScreen();
      }
    };
    screenTimer.current = setInterval(publish, 1500);
    publish();
  }

  async function selectFile(selected: File | undefined) {
    if (!selected) return;
    setFile(undefined);
    if (
      selected.size > 8192 ||
      selected.name.length > 128 ||
      !/\.(txt|md)$/iu.test(selected.name)
    ) {
      return setNotice("Choose a text or Markdown file under 8 KB.");
    }
    try {
      const text = await selected.text();
      if (!text.trim() || text.includes("\0"))
        return setNotice("The file must contain plain text.");
      setFile({ name: selected.name, text });
      setNotice("");
    } catch {
      setNotice("Could not read the selected file.");
    }
  }

  async function armWakeWord() {
    if (!config.wake_word || wakeArmed || session.mic !== "off") return;
    const check = new AbortController();
    wakeCheck.current = check;
    setWakeArmed(true);
    try {
      const result = await detectLocalWake(
        config.wake_word,
        "en-US",
        check.signal,
      );
      if (check.signal.aborted) return;
      setWakeDownloadable(result === "downloadable");
      if (result === "matched") {
        if (!ready && config.live_available) {
          setNotice("Wake phrase matched. Connecting to Gemini Live.");
          await session.connect();
        } else {
          setNotice(
            session.localMode
              ? "Wake phrase matched. Type or dictate a local command."
              : "Wake phrase matched. Start the Live microphone when ready.",
          );
        }
      } else if (result === "unavailable" || result === "downloadable") {
        setNotice(
          "On-device English recognition is unavailable. Start the microphone directly.",
        );
      } else {
        setNotice(
          "Wake phrase did not match. Try again or start the microphone directly.",
        );
      }
    } finally {
      if (wakeCheck.current === check) {
        wakeCheck.current = null;
        setWakeArmed(false);
      }
    }
  }

  async function dictateLocalCommand() {
    setWakeArmed(true);
    try {
      setDraft(
        await wakeSpeech.recognize({
          language: navigator.language,
          maxSeconds: 10,
        }),
      );
    } catch {
      setNotice(
        "Browser dictation is unavailable. You can still type a command.",
      );
    } finally {
      setWakeArmed(false);
    }
  }

  async function sendAttachment() {
    if (!attachment) return;
    const mime = attachment.type;
    if (
      mime !== "application/pdf" &&
      mime !== "image/png" &&
      mime !== "image/jpeg" &&
      mime !== "image/webp"
    ) {
      setNotice("Choose a PDF, PNG, JPEG, or WebP file.");
      return;
    }
    if (attachment.size > 120000) {
      setNotice("Choose a file up to 120 KB.");
      return;
    }
    try {
      const bytes = new Uint8Array(await attachment.arrayBuffer());
      const data = btoa(
        Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""),
      );
      if (session.send({ kind: "attachment", mime, data })) {
        setAttachment(undefined);
        setNotice("Attachment queued for Gemini analysis.");
      }
    } catch {
      setNotice("Could not read the selected attachment.");
    }
  }

  function decide(proposal: FridayProposal, approve: boolean) {
    if (
      session.send({
        kind: "decision",
        approval_id: proposal.approval_id,
        approve,
      })
    ) {
      setVoted((previous) => [...previous, proposal.approval_id]);
    }
  }

  function executeApproved(proposal: FridayProposal) {
    if (!session.released.includes(proposal.approval_id)) return;
    if (proposal.command && voiceEnabled) {
      session.pauseMedia();
      wakeSpeech.cancel();
      stopScreen();
      reviewInOri(proposal.command);
    } else if (proposal.url) {
      session.pauseMedia();
      stopScreen();
      window.open(proposal.url, "_blank", "noopener,noreferrer");
    } else if (proposal.file) {
      const url = URL.createObjectURL(
        new Blob([proposal.file.content], { type: "text/plain" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = proposal.file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    session.dismiss(proposal.approval_id);
  }

  return (
    <section
      className={styles.panel}
      id="friday-panel"
      hidden={hidden}
      aria-labelledby="friday-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
    >
      <header className={styles.row}>
        <h2 id="friday-title" ref={title} tabIndex={-1}>
          {config.name}
        </h2>
        <button type="button" onClick={close}>
          Close
        </button>
      </header>
      {ready && (
        <p className={styles.connection}>
          {session.localMode ? "Local session" : "Gemini Live"}
          {config.desktop_available && " / Windows companion available"}
          {screenActive && " / Screen preview active"}
        </p>
      )}
      {!ready && (
        <>
          <p>
            Starting a session connects to Gemini Live. Microphone and screen
            sharing have separate controls.
          </p>
          <button
            type="button"
            disabled={!config.live_available || session.status === "connecting"}
            onClick={() => void session.connect()}
          >
            {session.status === "connecting"
              ? "Connecting…"
              : "Start Gemini Live"}
          </button>
          <button
            type="button"
            disabled={session.status === "connecting"}
            onClick={() => void session.connect(true)}
          >
            Use local commands
          </button>
          {!config.live_available && (
            <p>
              Gemini Live needs an enabled, verified free-plan configuration.
            </p>
          )}
        </>
      )}
      {config.wake_word && (
        <button
          type="button"
          disabled={
            wakeArmed ||
            session.mic !== "off" ||
            session.status === "connecting"
          }
          onClick={() => void armWakeWord()}
        >
          {wakeArmed
            ? `Listening on this device for “${config.wake_word}”…`
            : `Arm “${config.wake_word}” locally`}
        </button>
      )}
      {config.wake_word && wakeDownloadable && (
        <button
          type="button"
          onClick={() =>
            void installLocalWakeLanguage("en-US").then((installed) => {
              setWakeDownloadable(!installed);
              setNotice(
                installed
                  ? "On-device English recognition is ready."
                  : "The browser could not install the language pack.",
              );
            })
          }
        >
          Install on-device English recognition
        </button>
      )}
      {(session.message || notice) && (
        <p role="status">{session.message || notice}</p>
      )}
      {session.proposals.map((proposal) => (
        <article
          className={styles.proposal}
          key={proposal.approval_id}
          aria-label="Friday action review"
          ref={
            proposal.approval_id === firstApproval ? firstProposal : undefined
          }
        >
          <p className={styles.reviewText}>{proposal.summary}</p>
          {proposal.command && <pre>{proposal.command}</pre>}
          {proposal.url && <pre>{proposal.url}</pre>}
          {proposal.file && (
            <details>
              <summary>Preview {proposal.file.name}</summary>
              <pre>{proposal.file.content}</pre>
            </details>
          )}
          <div className={styles.row}>
            {session.released.includes(proposal.approval_id) ? (
              <>
                <button type="button" onClick={() => executeApproved(proposal)}>
                  {proposal.command
                    ? "Review in Ori Voice"
                    : proposal.url
                      ? "Open approved link"
                      : "Download text file"}
                </button>
                <button
                  type="button"
                  onClick={() => session.dismiss(proposal.approval_id)}
                >
                  Dismiss
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={
                    voted.includes(proposal.approval_id) ||
                    Boolean(proposal.command && !voiceEnabled)
                  }
                  onClick={() => decide(proposal, true)}
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={voted.includes(proposal.approval_id)}
                  onClick={() => decide(proposal, false)}
                >
                  Decline
                </button>
              </>
            )}
          </div>
        </article>
      ))}
      {(ready || session.lines.length > 0) && (
        <div
          className={styles.transcript}
          ref={transcript}
          aria-label="Friday transcript"
          role="log"
        >
          {session.lines.map((line, index) => (
            <p key={index}>
              <strong>{line.role === "user" ? "You" : config.name}</strong>{" "}
              {line.text}
            </p>
          ))}
          {session.drafts.user && (
            <p>
              <strong>You</strong> {session.drafts.user}
            </p>
          )}
          {session.drafts.assistant && (
            <p>
              <strong>{config.name}</strong> {session.drafts.assistant}
            </p>
          )}
        </div>
      )}
      {ready && (
        <>
          <div className={styles.row}>
            {!session.localMode && (
              <>
                <button
                  type="button"
                  disabled={session.mic === "requesting" || wakeArmed}
                  onClick={() =>
                    session.mic === "on"
                      ? session.stopMic()
                      : void session.startMic()
                  }
                >
                  {session.mic === "on"
                    ? "Stop microphone"
                    : session.mic === "requesting"
                      ? "Requesting microphone…"
                      : "Start microphone"}
                </button>
                <button
                  type="button"
                  aria-pressed={session.spoken}
                  onClick={session.toggleSpeech}
                >
                  Speak replies
                </button>
              </>
            )}
            {session.localMode && wakeSpeech.supportsRecognition() && (
              <button
                type="button"
                disabled={wakeArmed}
                onClick={() => void dictateLocalCommand()}
              >
                Dictate using browser
              </button>
            )}
            <button type="button" onClick={session.end}>
              End session
            </button>
            <button
              type="button"
              className={styles.emergency}
              onClick={() => {
                stopScreen();
                wakeSpeech.cancel();
                session.emergencyStop();
              }}
            >
              Stop everything
            </button>
          </div>
          {session.mic === "on" && (
            <meter
              className={styles.level}
              aria-label="Microphone input level"
              min={0}
              max={1}
              value={session.level}
            />
          )}
          {session.firstAudio !== null && (
            <p className={styles.connection}>
              First audio received after {session.firstAudio} ms
            </p>
          )}
          <form className={styles.row} onSubmit={submit}>
            <input
              aria-label="Message Friday"
              value={draft}
              maxLength={2000}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button type="submit" disabled={!draft.trim()}>
              Send
            </button>
          </form>
          {!session.localMode && config.screen_sharing_available && (
            <div className={styles.row}>
              <button type="button" onClick={() => void selectScreen()}>
                {screenSending
                  ? "Stop screen sharing"
                  : screenActive
                    ? "Stop screen preview"
                    : "Choose screen"}
              </button>
              <video
                ref={video}
                hidden={!screenActive}
                muted
                playsInline
                aria-label="Local screen preview"
              />
              {screenActive && !screenSending && (
                <>
                  <button type="button" onClick={sendScreen}>
                    Send snapshot to Gemini
                  </button>
                  {config.screen_analysis_available && (
                    <button type="button" onClick={askScreen}>
                      Ask about this screen
                    </button>
                  )}
                  <button type="button" onClick={shareScreenBriefly}>
                    Share five frames with Gemini
                  </button>
                </>
              )}
            </div>
          )}
          {!session.localMode && config.file_operations_available && (
            <div>
              <label>
                Choose a text file{" "}
                <input
                  type="file"
                  accept=".txt,.md"
                  onChange={(event) => void selectFile(event.target.files?.[0])}
                />
              </label>
              {file && (
                <>
                  <details>
                    <summary>Preview {file.name}</summary>
                    <pre>{file.text}</pre>
                  </details>
                  <button
                    type="button"
                    onClick={() => {
                      if (session.send({ kind: "file", ...file })) {
                        setFile(undefined);
                        setNotice("Text file queued for Gemini.");
                      }
                    }}
                  >
                    Send file to Gemini
                  </button>
                </>
              )}
            </div>
          )}
          {!session.localMode && config.document_analysis_available && (
            <div>
              <label>
                Choose a PDF or image{" "}
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  onChange={(event) => setAttachment(event.target.files?.[0])}
                />
              </label>
              {attachment && (
                <button type="button" onClick={() => void sendAttachment()}>
                  Analyze {attachment.name} with Gemini
                </button>
              )}
            </div>
          )}
        </>
      )}
      {session.activities.length > 0 && (
        <details open className={styles.activity}>
          <summary>Execution timeline</summary>
          <ol>
            {session.activities.map((activity, index) => (
              <li key={index}>
                <span>{activity.label}</span> <strong>{activity.status}</strong>
                {activity.duration_ms != null && (
                  <span> · {activity.duration_ms} ms</span>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
      {config.background_available && (
        <FridayJobs
          latestJob={
            session.outcome?.status === "queued"
              ? session.outcome.record_id
              : undefined
          }
        />
      )}
      {Object.keys(session.timings).length > 0 && (
        <details className={styles.activity}>
          <summary>Voice latency</summary>
          <ul>
            {Object.entries({
              speech_to_proposal: "Speech to proposal",
              speech_to_audio: "Speech to first audio",
              speech_to_action: "Speech to action, including approval",
              approval_to_result: "Approval to result",
              interrupt_signal: "Voice to provider interruption",
            }).map(([metric, label]) => {
              const duration =
                session.timings[metric as keyof typeof session.timings];
              return duration == null ? null : (
                <li key={metric}>
                  {label} · {duration} ms
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {session.outcome && session.outcome.status !== "review_requested" && (
        <div role="status">
          <p>Action {session.outcome.status}.</p>
          {session.outcome.detail && <pre>{session.outcome.detail}</pre>}
        </div>
      )}
      {session.downloads.length > 0 && (
        <details open className={styles.activity}>
          <summary>Generated files and downloads</summary>
          <ul>
            {session.downloads.map((file, index) => (
              <li key={index}>
                <a
                  download={file.name}
                  href={`data:application/octet-stream;base64,${file.data}`}
                >
                  Download {file.name}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
