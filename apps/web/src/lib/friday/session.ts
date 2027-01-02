"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { components } from "@/generated/api";
import type { components as protocol } from "@/generated/friday";
import validateFridayOutput from "@/generated/friday-validator.cjs";
import { apiUrl, requestJson } from "@/lib/api";
import { addIdentity } from "@/lib/auth";
import { FridayPlayback, startFridayMic } from "./media";

export type FridayConfig = components["schemas"]["FridayConfig"];
export type FridayProposal = protocol["schemas"]["FridayToolPreview"];
type FridayInput = protocol["schemas"]["FridayInput"];
type FridayLogin = protocol["schemas"]["FridayLogin"];
type FridayOutcome = protocol["schemas"]["FridayToolOutcome"];
type FridayActivity = protocol["schemas"]["FridayActivity"];
type FridayTiming = protocol["schemas"]["FridayTiming"];
type Line = { role: "user" | "assistant"; text: string };

export function getFridayConfig(signal: AbortSignal) {
  return requestJson<FridayConfig>("/v1/friday/config", { signal });
}

export function useFridaySession() {
  const socket = useRef<WebSocket | null>(null);
  const opening = useRef<AbortController | null>(null);
  const ready = useRef(false);
  const playback = useRef<FridayPlayback | null>(null);
  const microphone = useRef<AbortController | null>(null);
  const finishMic = useRef<(() => void) | null>(null);
  const playbackEnabled = useRef(true);
  const [spoken, setSpoken] = useState(true);
  const [localMode, setLocalMode] = useState(false);
  const [status, setStatus] = useState<
    "idle" | "connecting" | "ready" | "ended"
  >("idle");
  const [mic, setMic] = useState<"off" | "requesting" | "on">("off");
  const [message, setMessage] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [drafts, setDrafts] = useState({ user: "", assistant: "" });
  const streamed = useRef({ user: "", assistant: "" });
  const [proposals, setProposals] = useState<FridayProposal[]>([]);
  const [outcome, setOutcome] = useState<FridayOutcome | null>(null);
  const [activities, setActivities] = useState<FridayActivity[]>([]);
  const [downloads, setDownloads] = useState<
    NonNullable<FridayOutcome["download"]>[]
  >([]);
  const [level, setLevel] = useState(0);
  const [firstAudio, setFirstAudio] = useState<number | null>(null);
  const [timings, setTimings] = useState<
    Partial<Record<FridayTiming["metric"], number>>
  >({});
  const turnStarted = useRef<number | null>(null);
  const [released, setReleased] = useState<string[]>([]);

  const send = useCallback((input: FridayInput) => {
    const connection = socket.current;
    if (!ready.current || connection?.readyState !== WebSocket.OPEN)
      return false;
    if (connection.bufferedAmount > 256_000) return false;
    connection.send(JSON.stringify(input));
    return true;
  }, []);

  const dispose = useCallback(() => {
    ready.current = false;
    opening.current?.abort();
    opening.current = null;
    microphone.current?.abort();
    microphone.current = null;
    finishMic.current = null;
    playback.current?.close();
    playback.current = null;
    const connection = socket.current;
    socket.current = null;
    if (connection) {
      connection.onopen =
        connection.onmessage =
        connection.onerror =
        connection.onclose =
          null;
      connection.close();
    }
  }, []);

  useEffect(() => dispose, [dispose]);

  const pauseMedia = useCallback(() => {
    if (microphone.current) {
      microphone.current.abort();
      microphone.current = null;
      finishMic.current = null;
      setMic("off");
      setLevel(0);
      send({ kind: "audio_end" });
    }
    playback.current?.stop();
    playbackEnabled.current = false;
    setSpoken(false);
  }, [send]);

  function completeTurn() {
    const parts = streamed.current;
    const additions: Line[] = [];
    if (parts.user.trim()) additions.push({ role: "user", text: parts.user });
    if (parts.assistant.trim())
      additions.push({ role: "assistant", text: parts.assistant });
    if (additions.length)
      setLines((previous) => [...previous, ...additions].slice(-40));
    streamed.current = { user: "", assistant: "" };
    setDrafts(streamed.current);
  }

  function end() {
    dispose();
    completeTurn();
    setProposals([]);
    setReleased([]);
    setMic("off");
    setLevel(0);
    turnStarted.current = null;
    setStatus("ended");
  }

  async function connect(local = false) {
    if (opening.current || socket.current) return;
    const attempt = new AbortController();
    opening.current = attempt;
    setLocalMode(local);
    setStatus("connecting");
    setMessage("");
    setLines([]);
    setOutcome(null);
    setActivities([]);
    setDownloads([]);
    setFirstAudio(null);
    setTimings({});
    try {
      if (!local && typeof AudioContext !== "undefined") {
        playback.current = new FridayPlayback();
        void playback.current.unlock().catch(() => undefined);
      }
      const headers = new Headers();
      await addIdentity(headers);
      if (attempt.signal.aborted) return;
      const url = new URL(apiUrl("/v1/friday/live"));
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const connection = new WebSocket(url);
      socket.current = connection;
      connection.onopen = () => {
        const login: FridayLogin = {
          kind: "start",
          token: headers.get("Authorization")?.replace(/^Bearer /u, "") ?? null,
          local,
          telemetry: true,
        };
        connection.send(JSON.stringify(login));
      };
      connection.onmessage = (event: MessageEvent<unknown>) => {
        if (connection !== socket.current || typeof event.data !== "string")
          return;
        let value: unknown;
        try {
          value = JSON.parse(event.data);
        } catch {
          return;
        }
        if (!validateFridayOutput(value)) return;
        switch (value.kind) {
          case "ready":
            ready.current = true;
            setStatus("ready");
            break;
          case "audio":
            if (turnStarted.current !== null && value.value) {
              setFirstAudio(
                Math.round(performance.now() - turnStarted.current),
              );
              turnStarted.current = null;
            }
            if (playbackEnabled.current && value.value) {
              try {
                playback.current?.enqueue(value.value);
              } catch {
                setMessage(
                  "Friday audio could not be played. The transcript is still available.",
                );
              }
            }
            break;
          case "input_text":
          case "output_text": {
            const role = value.kind === "input_text" ? "user" : "assistant";
            streamed.current[role] = (
              streamed.current[role] + (value.value ?? "")
            ).slice(0, 8000);
            setDrafts({ ...streamed.current });
            break;
          }
          case "turn_complete":
            completeTurn();
            break;
          case "interrupted":
            playback.current?.stop();
            completeTurn();
            break;
          case "resumed":
            setMessage(value.value ?? "");
            break;
          case "audio_idle":
            if (microphone.current) {
              microphone.current.abort();
              microphone.current = null;
              finishMic.current = null;
              send({ kind: "audio_end" });
              setMic("off");
              setLevel(0);
            }
            setMessage(value.value ?? "");
            break;
          case "proposal":
            setProposals((previous) => [...previous, value]);
            break;
          case "activity":
            setActivities((previous) => [...previous, value].slice(-36));
            break;
          case "timing":
            setTimings((previous) => ({
              ...previous,
              [value.metric]: value.milliseconds,
            }));
            break;
          case "outcome":
            setOutcome(value);
            if (value.download) {
              const artifact = value.download;
              setDownloads((previous) => [...previous, artifact].slice(-6));
            }
            if (value.status === "review_requested") {
              setReleased((previous) => [...previous, value.approval_id]);
            } else {
              setProposals((previous) =>
                previous.filter(
                  (item) => item.approval_id !== value.approval_id,
                ),
              );
            }
            break;
          case "error":
          case "ending":
          case "quota":
          case "stopped":
            setMessage(value.value || "The Gemini Live session ended.");
            end();
            break;
        }
      };
      connection.onerror = () =>
        setMessage("Friday could not connect. Check the Live configuration.");
      connection.onclose = () => {
        if (connection === socket.current) {
          setMessage((previous) => previous || "The Friday session closed.");
          end();
        }
      };
    } catch {
      if (!attempt.signal.aborted) {
        setMessage("Friday could not start a session.");
        end();
      }
    }
  }

  async function startMic() {
    if (!ready.current || microphone.current) return;
    const capture = new AbortController();
    microphone.current = capture;
    setMic("requesting");
    try {
      const stop = await startFridayMic(
        capture.signal,
        (data, amplitude) => {
          setLevel(amplitude);
          send({ kind: "audio", data });
        },
        () => {
          microphone.current = null;
          finishMic.current = null;
          turnStarted.current ??= performance.now();
          send({ kind: "audio_end" });
          setMic("off");
          setLevel(0);
        },
      );
      if (!capture.signal.aborted) {
        finishMic.current = stop;
        setMic("on");
      }
    } catch {
      if (!capture.signal.aborted) {
        microphone.current = null;
        setMic("off");
        setMessage(
          "Friday could not access the microphone. You can still type.",
        );
      }
    }
  }

  function toggleSpeech() {
    playbackEnabled.current = !playbackEnabled.current;
    setSpoken(playbackEnabled.current);
    if (playbackEnabled.current)
      void playback.current?.unlock().catch(() => undefined);
    else playback.current?.stop();
  }

  function text(value: string) {
    if (!send({ kind: "text", text: value })) return false;
    if (!localMode) turnStarted.current = performance.now();
    const line: Line = { role: "user", text: value };
    setLines((previous) => [...previous, line].slice(-40));
    return true;
  }

  function emergencyStop() {
    if (!send({ kind: "stop" })) {
      end();
      return;
    }
    pauseMedia();
    setMessage("Stop requested.");
    setProposals([]);
  }

  return {
    status,
    localMode,
    mic,
    spoken,
    message,
    lines,
    drafts,
    proposals,
    outcome,
    activities,
    downloads,
    level,
    firstAudio,
    timings,
    released,
    connect,
    end,
    emergencyStop,
    startMic,
    stopMic: () => finishMic.current?.(),
    toggleSpeech,
    pauseMedia,
    send,
    text,
    dismiss: (id: string) =>
      setProposals((previous) =>
        previous.filter((item) => item.approval_id !== id),
      ),
  };
}
