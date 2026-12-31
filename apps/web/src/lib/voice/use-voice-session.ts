"use client";

import { useEffect, useRef, useState } from "react";
import { ApiFailure, getTask } from "@/lib/api";
import {
  voiceApi,
  type VoiceConfig,
  type VoicePreview,
  type VoiceReply,
} from "./api";
import {
  readVoiceCollection,
  routeVoiceTranscript,
  type ActionDraft,
  type VoiceRead,
  type VoiceView,
} from "./routing";
import { isOutsideWorkspace } from "./command-text";
import {
  interpretWorkspaceResolution,
  shouldResolveWorkspaceIntent,
  workspaceClarification,
} from "./intent-resolution";
import { continueVoiceTurn } from "./dialogue";
import { inferAdviceLocale, translateCommand, workspaceCount } from "./locale";
import { VoiceSpeech, VoiceSpeechError } from "./speech";
import { earlyAdviceSentence, spokenAdvice, spokenDate } from "./playback";
import { parseWorkspaceCommand } from "./workspace-capabilities";
import { useWorkspaceVoice, type VoiceNavigate } from "./use-workspace-voice";
import { matchProductivityIntent } from "./productivity-intent";
import { useProductivity } from "./use-productivity";
import {
  buildWorkspacePlan,
  describeWorkspaceStep,
  executeWorkspacePlan,
  removeUnapprovedStep,
  voiceActionBody,
  type WorkspacePlan,
} from "./workspace-plan";
import {
  diagnosticsAvailable,
  timeVoiceRequest,
  type VoiceTrace,
} from "./diagnostics";

export const languages = {
  "en-IN": "English (India)",
  "en-US": "English (US)",
  "hi-IN": "हिन्दी",
  "te-IN": "తెలుగు",
} as const;

type Phase =
  | "idle"
  | "requesting"
  | "listening"
  | "userSpeaking"
  | "transcribing"
  | "thinking"
  | "executing"
  | "confirmation"
  | "speaking"
  | "interrupted"
  | "error";
type Line = { id: number; role: "user" | "assistant"; text: string };
type History = NonNullable<VoiceReply["history"]>;

const help =
  "I can show open tasks, find notes, and list goals or reminders. I can draft a new task, goal, note, or reminder for you to confirm. Try ‘show open tasks’ or ‘create task Print slides’.";

const speechMessages: Record<VoiceSpeechError["code"], string> = {
  unsupported:
    "Speech recognition is unavailable here. Type below or use cloud transcription if enabled.",
  permission:
    "Microphone access was denied. Check your browser permission or type below.",
  microphone: "No microphone is available. Connect one or type below.",
  "no-speech": "No speech was detected. Try again or type below.",
  network:
    "Browser speech recognition lost its connection. Try again or type below.",
  timeout: "Listening timed out. Try again or type below.",
  busy: "A microphone session is already running.",
  synthesis:
    "This browser could not play the answer. The full text is visible below.",
  recording: "Recording failed. Try a different microphone or type below.",
  aborted: "Listening stopped.",
};

export function useVoiceSession(
  config: VoiceConfig,
  navigate: VoiceNavigate,
  changed: () => void,
  activeSection: VoiceView,
) {
  const workspace = useWorkspaceVoice(navigate);
  const productivity = useProductivity(
    navigate,
    workspace.openResult,
    workspace.stageDeadline,
    (target) => {
      const current = document.documentElement.dataset.oriTheme ?? "light";
      if (current === target) return "Using the " + target + " theme.";
      return (
        workspace.execute({ id: "activate", target: "workspace.theme" }) ??
        "Close the dialog before changing the theme."
      );
    },
  );
  const [speech] = useState(() => new VoiceSpeech());
  const current = useRef<AbortController | null>(null);
  const receipt = useRef<VoicePreview | null>(null);
  const plan = useRef<WorkspacePlan | null>(null);
  const [planSummary, setPlanSummary] = useState<string[]>([]);
  const actionDraft = useRef<{ value: ActionDraft; expires: number } | null>(
    null,
  );
  const lastRead = useRef<VoiceRead | null>(null);
  const replayable = useRef<
    | VoiceRead
    | Extract<ReturnType<typeof routeVoiceTranscript>, { kind: "preview" }>
    | null
  >(null);
  const lastConfirmedRecord = useRef<string | undefined>(undefined);
  const lastTaskIds = useRef<string[]>([]);
  const aiHistory = useRef<History>([]);
  const lastReply = useRef<{
    text: string;
    spoken?: string;
    locale: VoiceConfig["default_language"];
  } | null>(null);
  const serial = useRef(0);
  const continuation = useRef(0);
  const continuationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyWrite = useRef(false);
  const lastTranscript = useRef({ text: "", at: 0 });
  const [phase, setPhase] = useState<Phase>("idle");
  const [lines, setLines] = useState<Line[]>([]);
  const [interim, setInterim] = useState("");
  const [replyDraft, setReplyDraft] = useState("");
  const [level, setLevel] = useState(0);
  const [cloudCapture, setCloudCapture] = useState(false);
  const [browserNeedsFallback, setBrowserNeedsFallback] = useState(false);
  const [fault, setFault] = useState("");
  const [pending, setPending] = useState<VoicePreview | null>(null);
  const [muted, setMuted] = useState(false);
  const [speakAnswers, setSpeakAnswers] = useState(true);
  const [language, setLanguage] = useState(config.default_language);
  const [rate, setRate] = useState(1);
  const [pitch, setPitch] = useState(1);
  const [voiceURI, setVoiceURI] = useState("");
  const [continuous, setContinuous] = useState(false);
  const [handsFreeActive, setHandsFreeActive] = useState(false);
  const [bargeIn, setBargeIn] = useState(false);
  const [diagnostics, setDiagnostics] = useState(false);
  const [trace, setTrace] = useState<VoiceTrace | null>(null);
  const bargeInAvailable =
    process.env.NEXT_PUBLIC_VOICE_EXPERIMENTAL_BARGE_IN === "true";
  const [settings, setSettings] = useState(false);
  const [shareContext, setShareContextValue] = useState(false);
  const [metrics, setMetrics] = useState({ local: 0, direct: 0, ai: 0, ms: 0 });

  useEffect(() => {
    function pauseCapture() {
      if (continuationTimer.current) clearTimeout(continuationTimer.current);
      if (!busyWrite.current) current.current?.abort();
      speech.cancel();
      setInterim("");
      setReplyDraft("");
      setLevel(0);
      setHandsFreeActive(false);
      if (!busyWrite.current) setPhase("interrupted");
    }
    function cancelOnHide() {
      if (document.hidden) pauseCapture();
    }
    document.addEventListener("visibilitychange", cancelOnHide);
    window.addEventListener("pagehide", pauseCapture);
    return () => {
      document.removeEventListener("visibilitychange", cancelOnHide);
      window.removeEventListener("pagehide", pauseCapture);
      if (continuationTimer.current) clearTimeout(continuationTimer.current);
      current.current?.abort();
      speech.cancel();
    };
  }, [speech]);

  function append(role: Line["role"], text: string) {
    const id = ++serial.current;
    setLines((old) => [...old.slice(-29), { id, role, text }]);
  }

  function start() {
    if (continuationTimer.current) clearTimeout(continuationTimer.current);
    current.current?.abort();
    speech.cancel();
    setFault("");
    setInterim("");
    setReplyDraft("");
    setLevel(0);
    const request = new AbortController();
    current.current = request;
    return request;
  }

  function report(error: unknown, signal: AbortSignal) {
    if (signal.aborted) return;
    setPhase(receipt.current ? "confirmation" : "error");
    setFault(
      error instanceof VoiceSpeechError
        ? speechMessages[error.code]
        : error instanceof ApiFailure
          ? error.message
          : "ORI Voice couldn't complete that request. Try again.",
    );
  }

  async function play(
    text: string,
    signal: AbortSignal,
    enabled = speakAnswers,
    locale = language,
    measured?: VoiceTrace,
    onSpeechStart?: () => void,
  ) {
    if (!text.trim() || !enabled || signal.aborted) return;
    setPhase("speaking");
    try {
      const start = performance.now();
      await speech.speak(text, {
        language: locale,
        rate,
        voiceURI,
        pitch,
        onStart: () => {
          if (measured && measured.playbackStarted === undefined) {
            measured.playbackStarted = performance.now();
            measured.ttsStartMs = measured.playbackStarted - start;
          }
          if (!signal.aborted) onSpeechStart?.();
        },
      });
      if (measured && measured.playbackStarted !== undefined)
        measured.playbackFinished = performance.now();
    } catch (error) {
      if (!signal.aborted) report(error, signal);
    }
  }

  function setPreview(value: VoicePreview | null) {
    receipt.current = value;
    setPending(value);
  }

  async function decide(
    confirm: boolean,
    signal: AbortSignal,
    measured?: VoiceTrace,
  ) {
    const action = receipt.current;
    if (!action) return "There is no pending action.";
    busyWrite.current = true;
    setPhase("executing");
    try {
      if (confirm) {
        const result = await timeVoiceRequest(measured, "confirmation", () =>
          voiceApi.confirm(action.id, signal),
        );
        lastConfirmedRecord.current = result.record_id;
        if (!signal.aborted) {
          setPreview(null);
          changed();
        }
        return `Created ${result.kind}: ${action.title}.`;
      }
      await timeVoiceRequest(measured, "cancellation", () =>
        voiceApi.cancel(action.id, signal),
      );
      if (!signal.aborted) setPreview(null);
      return "Action cancelled.";
    } catch (error) {
      if (
        !signal.aborted &&
        error instanceof ApiFailure &&
        ["voice_action_closed", "voice_action_not_found"].includes(error.code)
      )
        setPreview(null);
      throw error;
    } finally {
      busyWrite.current = false;
    }
  }

  async function route(
    text: string,
    signal: AbortSignal,
    onClose: () => void,
    measured?: VoiceTrace,
    fromSpeech = false,
  ) {
    const startTime = performance.now();
    const now = new Date();
    const saved = actionDraft.current;
    const draft = saved && saved.expires > +now ? saved.value : null;
    const translation = translateCommand(text, fromSpeech);
    let locale = translation?.language ?? inferAdviceLocale(text) ?? language;
    const normalized = translation?.text ?? text;
    const blocked = isOutsideWorkspace(normalized);
    const initialRoute = routeVoiceTranscript(normalized, now);
    const turn = blocked
      ? { route: initialRoute }
      : continueVoiceTurn(
          text,
          initialRoute,
          draft,
          receipt.current,
          lastRead.current,
          now,
          lastTaskIds.current,
        );
    const contextualFollowUp = turn.route !== initialRoute;
    const command = blocked ? undefined : parseWorkspaceCommand(normalized);
    const dictated = workspace.handleDictation(text);
    let intent =
      !dictated &&
      !blocked &&
      !contextualFollowUp &&
      text.length <= 2000 &&
      config.local_commands_enabled
        ? matchProductivityIntent(normalized)
        : undefined;
    const proposal =
      !dictated &&
      !blocked &&
      !contextualFollowUp &&
      config.local_commands_enabled
        ? buildWorkspacePlan(translation?.text ?? text, now)
        : undefined;
    const localWorkspaceTurn =
      config.local_commands_enabled &&
      !contextualFollowUp &&
      command &&
      (command.id !== "activate" ||
        turn.route.kind === "ai" ||
        turn.route.kind === "unsupported");
    const replay =
      intent?.intent === "replayOperation" &&
      !receipt.current &&
      !workspace.confirmation &&
      !plan.current
        ? replayable.current
        : null;
    let routed = replay ?? turn.route;
    let usedIntentProvider = false;
    if (measured) {
      measured.transcript = text;
      measured.routedAt = performance.now();
      measured.routingMs = measured.routedAt - startTime;
      measured.intent =
        dictated || intent || proposal || plan.current || localWorkspaceTurn
          ? "workspace"
          : routed.kind;
      measured.tool =
        intent?.intent ??
        ("action" in routed
          ? routed.action
          : "collection" in routed
            ? routed.collection
            : "view" in routed
              ? routed.view
              : undefined);
      setTrace({ ...measured });
    }
    let counter: "local" | "direct" | "ai" = "local";
    let answer = "";
    let spoken: string | undefined;
    const audio: { early?: { text: string; playback: Promise<void> } } = {};
    let follow = true;
    let routedMs: number | null = null;
    let affectedRecord: string | undefined;
    let failed = false;
    const pendingBefore = receipt.current !== null;
    lastConfirmedRecord.current = undefined;
    if (routed.kind === "empty") {
      setPhase(receipt.current ? "confirmation" : "idle");
      return false;
    }
    try {
      if (
        routed.kind === "ai" &&
        !dictated &&
        !intent &&
        !proposal &&
        !plan.current &&
        !receipt.current &&
        !workspace.confirmation &&
        !localWorkspaceTurn &&
        config.local_commands_enabled &&
        shouldResolveWorkspaceIntent(normalized)
      ) {
        const transcript = routed.text;
        routed = { kind: "clarify", message: workspaceClarification };
        if (config.intent_resolution_available) {
          usedIntentProvider = true;
          setPhase("thinking");
          try {
            const resolved = await timeVoiceRequest(
              measured,
              "workspace intent",
              () =>
                voiceApi.resolveIntent(
                  {
                    transcript,
                    language: locale,
                    active_section: shareContext ? activeSection : undefined,
                    previous_read: shareContext
                      ? lastRead.current?.collection === "conversations"
                        ? "chat"
                        : lastRead.current?.collection
                      : undefined,
                  },
                  signal,
                ),
            );
            if (signal.aborted) return false;
            const proposal = interpretWorkspaceResolution(resolved, transcript);
            routed = proposal.route ?? routed;
            intent = proposal.intent;
            if (measured) {
              measured.intent = intent?.intent ?? routed.kind;
              measured.tool = resolved.capability;
            }
          } catch (error) {
            if (signal.aborted) return false;
            if (measured && error instanceof ApiFailure)
              measured.error = error.code;
          }
        }
      }
      if (
        !dictated &&
        !proposal &&
        !localWorkspaceTurn &&
        !plan.current &&
        turn.invalidate &&
        receipt.current
      )
        await decide(false, signal, measured);
      if (signal.aborted) return false;
      if (
        !dictated &&
        !proposal &&
        !localWorkspaceTurn &&
        !plan.current &&
        routed.kind === "clarify" &&
        routed.draft
      ) {
        if (receipt.current) await decide(false, signal, measured);
        if (signal.aborted) return false;
        actionDraft.current = { value: routed.draft, expires: +now + 120_000 };
      } else if (
        (!dictated && !localWorkspaceTurn && routed.kind !== "local") ||
        (routed.kind === "local" &&
          (routed.action === "cancel" || routed.action === "clear"))
      ) {
        actionDraft.current = null;
      }
      if (routed.kind !== "local" && !dictated) append("user", text);
      if (dictated) answer = dictated;
      else if (plan.current || proposal) {
        const currentPlan = plan.current;
        const removedStep = /^remove step (\d+)$/iu.exec(
          text.trim().replace(/[.!?]+$/u, ""),
        );
        follow = false;
        if (
          currentPlan &&
          routed.kind === "local" &&
          routed.action === "hold"
        ) {
          answer = "The proposed plan is still waiting for confirmation.";
        } else if (currentPlan && removedStep) {
          const index = Number(removedStep[1]) - 1;
          answer =
            removeUnapprovedStep(currentPlan, index) ??
            "Removed step " + (index + 1) + " from the preview.";
          if (!currentPlan.steps.length) plan.current = null;
          setPlanSummary(currentPlan.steps.map(describeWorkspaceStep));
        } else if (currentPlan && command?.id === "cancel") {
          const step = currentPlan.steps[currentPlan.next];
          plan.current = null;
          setPlanSummary([]);
          if (step?.kind === "create" && step.receipt)
            await voiceApi
              .cancel(step.receipt.id, signal)
              .catch(() => undefined);
          answer =
            "Plan cancelled. " +
            currentPlan.next +
            " completed steps are unchanged.";
        } else if (currentPlan && command?.id === "confirm") {
          if (
            +now >= currentPlan.expires ||
            document.querySelector("dialog[open]:modal")
          ) {
            answer =
              +now >= currentPlan.expires
                ? "The plan expired. Check the workspace before starting again."
                : "Close the current dialog and confirm the plan again.";
            if (+now >= currentPlan.expires) {
              plan.current = null;
              setPlanSummary([]);
            }
          } else {
            busyWrite.current = true;
            setPhase("executing");
            try {
              counter = "direct";
              const result = await executeWorkspacePlan(
                currentPlan,
                navigate,
                changed,
                signal,
              );
              answer = result.result;
              if (result.finished) {
                plan.current = null;
                setPlanSummary([]);
              }
            } finally {
              busyWrite.current = false;
            }
          }
        } else if (currentPlan && !proposal) {
          answer =
            "Say confirm action, cancel action, or restate the full corrected plan.";
        } else if (proposal && "error" in proposal) {
          answer = proposal.error;
        } else if (
          proposal &&
          (receipt.current || workspace.confirmation || currentPlan?.next)
        ) {
          answer =
            "Confirm or cancel the current action before starting a new plan.";
        } else if (proposal) {
          plan.current = proposal;
          const steps = proposal.steps.map(describeWorkspaceStep);
          setPlanSummary(steps);
          answer =
            "Proposed plan. " +
            steps.join(". ") +
            ". Say confirm action or cancel action.";
        }
      } else if (intent && !replay) {
        if (
          receipt.current ||
          (workspace.confirmation &&
            intent.intent !== "deadlineEdit" &&
            intent.intent !== "history")
        ) {
          answer =
            "Confirm or cancel the pending action before starting another operation.";
        } else if (intent.intent === "replayOperation") {
          answer = "There is no eligible read or creation draft to repeat.";
        } else {
          setPhase("executing");
          if (intent.intent === "search" || intent.intent === "briefing")
            productivity.remember([]);
          const result = await productivity.execute(intent, now, signal);
          if (result) {
            answer = result.text;
            affectedRecord = result.reference;
            counter = result.touchedApi ? "direct" : "local";
            follow = false;
            const preview = result.preview;
            if (preview) {
              counter = "direct";
              const action = await timeVoiceRequest(
                measured,
                "productivity preview",
                () =>
                  voiceApi.preview(
                    voiceActionBody(preview),
                    crypto.randomUUID(),
                    signal,
                  ),
              );
              signal.throwIfAborted();
              setPreview(action);
              answer =
                preview.action === "note"
                  ? "Review the plan note and confirm to save it to Notes."
                  : "Review the suggested task and confirm to create it.";
            }
          } else if (intent.intent === "record" && command) {
            answer =
              workspace.execute(command) ??
              "There is no available result at that position.";
          } else if (intent.intent === "deadlineEdit") {
            answer =
              "Open a specific task from an Ori result before changing its deadline.";
          }
        }
      } else if (
        localWorkspaceTurn &&
        receipt.current &&
        !["confirm", "cancel"].includes(command.id)
      ) {
        answer =
          "Confirm or cancel the current action before using workspace controls.";
      } else if (localWorkspaceTurn && !replay) {
        answer = workspace.execute(command) ?? "";
        if (answer) follow = false;
        else if (command.id === "activate")
          answer =
            "No available control matches that name. Say show numbers or what can I do here.";
      }
      if (!answer)
        switch (routed.kind) {
          case "local": {
            // Interruption, confirmation and cancellation stay available with shortcuts disabled.
            if (
              !config.local_commands_enabled &&
              ![
                "confirm",
                "cancel",
                "stopSpeaking",
                "stopListening",
                "end",
              ].includes(routed.action)
            ) {
              answer = "Voice shortcuts are disabled. Use the panel controls.";
              break;
            }
            switch (routed.action) {
              case "stopSpeaking":
              case "stopListening":
                follow = false;
                break;
              case "repeat":
                answer = lastReply.current?.text ?? "Nothing to replay yet.";
                spoken = lastReply.current?.spoken;
                locale = lastReply.current?.locale ?? locale;
                break;
              case "back":
                navigate("back");
                answer = "Opened the previous workspace.";
                break;
              case "settings":
                setSettings(true);
                break;
              case "clear":
                workspace.reset();
                productivity.reset();
                replayable.current = null;
                if (receipt.current) await decide(false, signal, measured);
                if (signal.aborted) return false;
                aiHistory.current = [];
                lastRead.current = null;
                lastTaskIds.current = [];
                lastReply.current = null;
                setLines([]);
                follow = false;
                break;
              case "end":
                onClose();
                return false;
              case "faster":
                setRate((old) => Math.min(1.7, old + 0.15));
                break;
              case "slower":
                setRate((old) => Math.max(0.6, old - 0.15));
                break;
              case "help":
                answer = help;
                break;
              case "hold":
                answer =
                  receipt.current || workspace.confirmation
                    ? "The action is still waiting for confirmation."
                    : "There is no action waiting for confirmation.";
                follow = false;
                break;
              case "confirm":
              case "cancel": {
                const pendingAction = receipt.current;
                counter = "direct";
                answer =
                  routed.action === "cancel" && draft && !receipt.current
                    ? "Draft cancelled."
                    : routed.action === "cancel" &&
                        !receipt.current &&
                        productivity.cancelSchedule()
                      ? "Schedule draft cancelled."
                      : await decide(
                          routed.action === "confirm",
                          signal,
                          measured,
                        );
                if (
                  routed.action === "confirm" &&
                  pendingAction?.when &&
                  locale.startsWith("en")
                ) {
                  const date = spokenDate(new Date(pendingAction.when), locale);
                  if (pendingAction.kind === "reminder")
                    spoken = `Your reminder is set for ${date}.`;
                  if (pendingAction.kind === "task")
                    spoken = `Done. Your task is due ${date}.`;
                }
                break;
              }
              case "mute":
                setMuted(true);
                follow = false;
                break;
              case "unmute":
                setMuted(false);
                break;
              case "language":
                setLanguage(routed.language);
                follow = false;
                break;
            }
            break;
          }
          case "navigate":
            if (document.querySelector("dialog[open]:modal")) {
              answer = "Close the current dialog before changing sections.";
              break;
            }
            lastRead.current = null;
            lastTaskIds.current = [];
            navigate(routed.view);
            answer = `Opened ${routed.view}.`;
            break;
          case "read": {
            const read = routed;
            counter = "direct";
            setPhase("executing");
            // Clear prior ordinals before a replacement read, including failures.
            lastTaskIds.current = [];
            productivity.remember([]);
            const result = await timeVoiceRequest(
              measured,
              "workspace read",
              () => readVoiceCollection(read, signal),
            );
            if (signal.aborted) return false;
            lastRead.current = routed;
            replayable.current = routed;
            const view =
              routed.collection === "conversations"
                ? "chat"
                : routed.collection;
            productivity.remember(
              result.items.map((item) => ({
                id: item.id,
                view,
                title: item.label,
                due: item.date,
                status: item.status,
              })),
            );
            if (routed.collection === "tasks")
              lastTaskIds.current = result.items.map((item) => item.id);
            const localized = routed.goalProgress
              ? undefined
              : workspaceCount(locale, result.total);
            answer = [
              localized ?? result.summary,
              ...result.items.map(
                (item, index) => `${index + 1}. ${item.label}`,
              ),
            ].join("\n");
            spoken = localized
              ? `${localized} ${result.items
                  .slice(0, 3)
                  .map((item) => item.label)
                  .join(", ")}`
              : result.summary;
            break;
          }
          case "detail": {
            const recordId = routed.id;
            counter = "direct";
            setPhase("executing");
            const task = await timeVoiceRequest(measured, "task detail", () =>
              getTask(recordId, signal),
            );
            if (signal.aborted) return false;
            const due = task.due_at
              ? new Date(task.due_at).toLocaleString(locale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })
              : null;
            spoken =
              [
                task.title,
                `Status: ${task.status.replaceAll("_", " ")}`,
                due ? `Due ${due}` : "No deadline",
              ].join(". ") + ".";
            answer = task.description
              ? `${spoken}\n${task.description}`
              : spoken;
            break;
          }
          case "preview": {
            const draftRoute = routed;
            if (workspace.confirmation) {
              answer = "Confirm or cancel the current workspace action first.";
              break;
            }
            counter = "direct";
            setPhase("executing");
            if (receipt.current) await decide(false, signal, measured);
            if (signal.aborted) return false;
            const preview = await timeVoiceRequest(measured, "preview", () =>
              voiceApi.preview(
                voiceActionBody(draftRoute),
                crypto.randomUUID(),
                signal,
              ),
            );
            if (signal.aborted) return false;
            setPreview(preview);
            replayable.current = routed;
            answer =
              locale === "hi-IN"
                ? "पूर्वावलोकन देखें और तैयार होने पर पुष्टि करें।"
                : locale === "te-IN"
                  ? "ప్రివ్యూ చూసి, సిద్ధంగా ఉన్నప్పుడు నిర్ధారించండి."
                  : `Review the ${preview.kind} preview and confirm when ready.`;
            follow = false;
            break;
          }
          case "clarify":
          case "unsupported":
            answer = routed.message;
            follow = routed.kind === "clarify" && Boolean(routed.draft);
            break;
          case "ai": {
            const message = routed.text;
            if (!config.reply_available) {
              answer =
                "AI replies are unavailable. You can still navigate, read workspace records, and create items with confirmation.";
              follow = false;
              break;
            }
            counter = "ai";
            setPhase("thinking");
            const aiStart = performance.now();
            const result = await timeVoiceRequest(measured, "AI response", () =>
              voiceApi.reply(
                {
                  message,
                  history: aiHistory.current,
                  language: locale,
                  share_context: shareContext,
                },
                signal,
                (partial) => {
                  if (measured && partial.trim())
                    measured.firstAiDeltaMs ??= performance.now() - aiStart;
                  setReplyDraft(partial);
                  if (
                    !audio.early &&
                    speakAnswers &&
                    !receipt.current &&
                    !signal.aborted
                  ) {
                    const sentence = earlyAdviceSentence(partial, locale);
                    if (sentence)
                      audio.early = {
                        text: sentence,
                        playback: play(
                          sentence,
                          signal,
                          true,
                          locale,
                          measured,
                        ),
                      };
                  }
                },
              ),
            );
            if (signal.aborted) return false;
            answer = result.text;
            spoken = spokenAdvice(answer, locale).join(" ");
            aiHistory.current = [
              ...aiHistory.current.slice(-4),
              { role: "user", content: routed.text.slice(0, 500) },
              { role: "assistant", content: answer.slice(0, 500) },
            ];
            break;
          }
        }
      if (signal.aborted) return false;
      routedMs = performance.now() - startTime;
      if (answer) {
        setReplyDraft("");
        lastReply.current = { text: answer, spoken, locale };
        append("assistant", answer);
        const monitor =
          bargeInAvailable && bargeIn && !muted && !receipt.current
            ? () =>
                speech.monitorForInterruption(
                  () => {
                    if (!signal.aborted) void listen(false, onClose);
                  },
                  (value) => {
                    if (!signal.aborted) setLevel(value);
                  },
                )
            : undefined;
        try {
          let remaining = spoken ?? answer;
          if (audio.early) {
            await audio.early.playback;
            if (remaining.startsWith(audio.early.text))
              remaining = remaining.slice(audio.early.text.length).trimStart();
          }
          await play(
            remaining,
            signal,
            speakAnswers,
            locale,
            measured,
            monitor,
          );
        } finally {
          // A detection-triggered turn already disposed its own monitor.
          if (!signal.aborted) speech.endInterruptionMonitor();
        }
      }
      if (!signal.aborted)
        setPhase(receipt.current || plan.current ? "confirmation" : "idle");
      return follow;
    } catch (error) {
      failed = true;
      if (audio.early && !signal.aborted) speech.stopSpeaking();
      report(error, signal);
      if (measured)
        measured.error =
          error instanceof ApiFailure || error instanceof VoiceSpeechError
            ? error.code
            : "request_failed";
      return false;
    } finally {
      if (!signal.aborted) {
        setReplyDraft("");
        const elapsed = routedMs ?? performance.now() - startTime;
        if (measured)
          setTrace({
            ...measured,
            processingMs: elapsed,
            completed: performance.now(),
          });
        const provider = usedIntentProvider ? "ai" : counter;
        setMetrics((old) => ({
          ...old,
          [provider]: old[provider] + 1,
          ms: old.ms + elapsed,
        }));
        if (
          !dictated &&
          intent?.intent !== "history" &&
          !(
            routed.kind === "local" &&
            ["repeat", "clear"].includes(routed.action)
          )
        ) {
          const capability =
            intent?.intent ??
            (proposal
              ? "workspace plan"
              : localWorkspaceTurn
                ? command.id
                : "action" in routed
                  ? routed.action
                  : routed.kind);
          productivity.noteActivity({
            request: text.slice(0, 200),
            capability,
            outcome: failed
              ? "Operation failed. Check the current workspace and try again."
              : answer || "No result was returned.",
            elapsed,
            provider,
            recordId: affectedRecord ?? lastConfirmedRecord.current,
            confirmation: lastConfirmedRecord.current
              ? "confirmed"
              : pendingBefore &&
                  !receipt.current &&
                  routed.kind === "local" &&
                  routed.action === "cancel" &&
                  !failed
                ? "cancelled"
                : receipt.current
                  ? "pending"
                  : undefined,
          });
        }
      }
    }
  }

  async function submit(text: string, onClose: () => void) {
    if (!text.trim() || busyWrite.current) return;
    setHandsFreeActive(false);
    const request = start();
    const measured: VoiceTrace | undefined =
      diagnosticsAvailable && diagnostics
        ? { provider: "typed", started: performance.now() }
        : undefined;
    await route(text.trim().slice(0, 2000), request.signal, onClose, measured);
  }

  async function listen(cloud: boolean, onClose: () => void, resume = false) {
    if (muted || busyWrite.current) return;
    if (!resume) continuation.current = 0;
    const { signal } = start();
    setCloudCapture(cloud);
    setBrowserNeedsFallback(false);
    const keepListening = !cloud && config.continuous_enabled && continuous;
    setHandsFreeActive(keepListening);
    const measured: VoiceTrace | undefined =
      diagnosticsAvailable && diagnostics
        ? {
            provider: cloud ? "groq-wav" : "browser",
            started: performance.now(),
          }
        : undefined;
    if (measured) setTrace(measured);
    setPhase("requesting");
    try {
      let text: string;
      if (cloud) {
        const audio = await speech.record({
          maxSeconds: config.max_audio_seconds,
          onListening: () => {
            if (!signal.aborted) setPhase("listening");
          },
          onLevel: (value) => {
            if (!signal.aborted) setLevel(value);
          },
        });
        if (signal.aborted) return;
        setLevel(0);
        setPhase("transcribing");
        if (measured) measured.speechEnd = performance.now();
        text = (
          await timeVoiceRequest(measured, "cloud transcription", () =>
            voiceApi.transcribe(audio, language, signal),
          )
        ).text;
      } else {
        text = await speech.recognize({
          language,
          maxSeconds: config.max_audio_seconds,
          onListening: () => {
            if (!signal.aborted) setPhase("listening");
          },
          onSpeaking: () => {
            if (!signal.aborted) setPhase("userSpeaking");
          },
          onSpeechEnd: () => {
            if (measured) measured.speechEnd = performance.now();
          },
          onInterim: (value) => {
            if (!signal.aborted) setInterim(value);
          },
        });
      }
      if (signal.aborted) return;
      const transcript = text.trim().slice(0, 2000);
      if (!transcript) throw new VoiceSpeechError("no-speech");
      if (measured) measured.recognized = performance.now();
      setInterim("");
      const now = performance.now();
      if (
        lastTranscript.current.text === transcript &&
        now - lastTranscript.current.at < 1500
      ) {
        setPhase(receipt.current ? "confirmation" : "idle");
        setHandsFreeActive(false);
        return;
      }
      lastTranscript.current = { text: transcript, at: now };
      const follow = await route(transcript, signal, onClose, measured, true);
      if (
        follow &&
        !signal.aborted &&
        !cloud &&
        config.continuous_enabled &&
        continuous &&
        !document.hidden &&
        ++continuation.current < 6
      ) {
        continuationTimer.current = setTimeout(
          () => void listen(false, onClose, true),
          300,
        );
      } else if (!signal.aborted) setHandsFreeActive(false);
    } catch (error) {
      if (signal.aborted) return;
      if (
        !cloud &&
        error instanceof VoiceSpeechError &&
        ["no-speech", "network", "timeout", "unsupported"].includes(error.code)
      ) {
        setBrowserNeedsFallback(true);
      }
      setInterim("");
      setLevel(0);
      setHandsFreeActive(false);
      if (measured)
        setTrace({
          ...measured,
          error:
            error instanceof VoiceSpeechError || error instanceof ApiFailure
              ? error.code
              : "capture_failed",
          completed: performance.now(),
        });
      report(error, signal);
    }
  }

  function interrupt() {
    if (busyWrite.current) return;
    start();
    setHandsFreeActive(false);
    setPhase(receipt.current ? "confirmation" : "interrupted");
  }

  function mute() {
    if (!muted) interrupt();
    setMuted(!muted);
  }

  function setShareContext(value: boolean) {
    // Earlier model answers may contain facts from a shared snapshot.
    aiHistory.current = [];
    if (!busyWrite.current) interrupt();
    setShareContextValue(value);
  }

  function previewVoice() {
    if (busyWrite.current) return;
    const { signal } = start();
    const example =
      language === "hi-IN"
        ? "नमस्ते, मैं आपकी सहायता के लिए तैयार हूँ।"
        : language === "te-IN"
          ? "నమస్కారం, నేను మీకు సహాయం చేయడానికి సిద్ధంగా ఉన్నాను."
          : "Hello, I’m Ori. What are we working on today?";
    void play(example, signal, true).then(() => {
      if (!signal.aborted) setPhase(receipt.current ? "confirmation" : "idle");
    });
  }

  return {
    productivity,
    workspace,
    planSummary,
    phase,
    lines,
    interim,
    replyDraft,
    level,
    cloudCapture,
    browserNeedsFallback,
    fault,
    pending,
    muted,
    speakAnswers,
    setSpeakAnswers,
    language,
    setLanguage,
    rate,
    setRate,
    pitch,
    setPitch,
    previewVoice,
    voiceURI,
    setVoiceURI,
    continuous,
    setContinuous,
    handsFreeActive,
    bargeIn,
    setBargeIn,
    bargeInAvailable,
    trace,
    diagnostics,
    setDiagnostics,
    settings,
    setSettings,
    shareContext,
    setShareContext,
    metrics,
    submit,
    listen,
    interrupt,
    mute,
    speech,
  };
}
