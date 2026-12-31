import { useEffect, useState } from "react";
import type { VoiceTrace } from "@/lib/voice/diagnostics";
import styles from "./voice-assistant.module.css";

const ms = (value?: number) =>
  value === undefined ? "Unavailable" : `${Math.round(value)} ms`;

export function VoiceDiagnostics({
  trace,
  interim,
  language,
  recordingLevel,
  recognition,
}: {
  trace: VoiceTrace | null;
  interim: string;
  language: string;
  recordingLevel?: number;
  recognition: boolean;
}) {
  const [permission, setPermission] = useState("Unavailable");
  const [input, setInput] = useState("Unknown");
  useEffect(() => {
    let active = true;
    let status: PermissionStatus | undefined;
    const update = () => {
      if (active && status) setPermission(status.state);
    };
    const devices = navigator.mediaDevices;
    const enumerate = () =>
      void devices
        ?.enumerateDevices?.()
        .then((available) => {
          if (active)
            setInput(
              available.some((device) => device.kind === "audioinput")
                ? "Input listed"
                : "No input listed",
            );
        })
        .catch(() => undefined);
    enumerate();
    devices?.addEventListener?.("devicechange", enumerate);
    void navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((value) => {
        if (!active) return;
        status = value;
        update();
        status.addEventListener("change", update);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      status?.removeEventListener("change", update);
      devices?.removeEventListener?.("devicechange", enumerate);
    };
  }, []);
  const detection =
    trace?.recognized !== undefined && trace.speechEnd !== undefined
      ? trace.recognized - trace.speechEnd
      : undefined;
  const total =
    trace?.completed !== undefined
      ? trace.completed - trace.started
      : undefined;
  const voiceRoundTrip =
    trace?.speechEnd !== undefined && trace.playbackFinished !== undefined
      ? trace.playbackFinished - trace.speechEnd
      : undefined;
  return (
    <section
      className={styles.preview}
      aria-label="Development voice diagnostics"
    >
      <strong>Development diagnostics</strong>
      <div>Microphone {input}</div>
      <div>Microphone permission {permission}</div>
      <div>
        {recordingLevel !== undefined
          ? `recording level ${Math.round(recordingLevel * 100)}%`
          : trace?.provider === "browser"
            ? "browser recognition does not report an input level"
            : "no active Groq recording"}
      </div>
      <div>Recognition {recognition ? "available" : "unavailable"}</div>
      <div>Language {language}</div>
      <div>Provider {trace?.provider ?? "idle"}</div>
      <div>
        Interim {interim || "—"} · final {trace?.transcript || "—"}
      </div>
      <div>
        Intent {trace?.intent ?? "—"} · tool {trace?.tool ?? "—"}
      </div>
      <div>Speech end to transcript {ms(detection)}</div>
      <div>
        Routing {ms(trace?.routingMs)} and processing {ms(trace?.processingMs)}
      </div>
      <div>First AI delta {ms(trace?.firstAiDeltaMs)}</div>
      <div>
        Playback startup {ms(trace?.ttsStartMs)} and total {ms(total)}
      </div>
      {trace?.backend?.map(({ operation, started, finished }, index) => (
        <div key={index}>
          {operation} started +{ms(started - trace.started)} and finished{" "}
          {finished === undefined
            ? "Unavailable"
            : `+${ms(finished - trace.started)}`}{" "}
          with duration{" "}
          {ms(finished === undefined ? undefined : finished - started)}
        </div>
      ))}
      <div>
        Routing finished{" "}
        {ms(
          trace?.routedAt === undefined
            ? undefined
            : trace.routedAt - trace.started,
        )}{" "}
        into turn. Speech end to playback end {ms(voiceRoundTrip)}.
      </div>
      <div>Audible onset requires listening.</div>
      {trace?.error && <div>Error {trace.error}</div>}
    </section>
  );
}
