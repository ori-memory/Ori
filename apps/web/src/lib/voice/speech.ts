import { chooseVoice, spokenSentences } from "./playback";
import { VoiceActivityGate } from "./activity";

const SAMPLE_RATE = 16_000;
const NO_SPEECH_MS = 8_000;
const FINISH_GRACE_MS = 700;

export type VoiceSpeechErrorCode =
  | "unsupported"
  | "permission"
  | "microphone"
  | "no-speech"
  | "network"
  | "timeout"
  | "busy"
  | "synthesis"
  | "recording"
  | "aborted";

const errorText: Record<VoiceSpeechErrorCode, string> = {
  unsupported: "Speech is unavailable in this browser. You can type instead.",
  permission:
    "Microphone access was denied. Check your browser permissions or type instead.",
  microphone:
    "A microphone is unavailable. Check its connection or type instead.",
  "no-speech":
    "I didn’t hear anything. Try the microphone again or type instead.",
  network:
    "The browser’s speech service lost its connection. You can type instead.",
  timeout: "Speech took too long. You can try again or type instead.",
  busy: "Another speech operation is still active.",
  synthesis:
    "This device couldn’t speak the response. You can read it in the conversation.",
  recording: "Audio recording couldn’t start. You can type instead.",
  aborted: "Speech was stopped.",
};

export class VoiceSpeechError extends Error {
  constructor(public readonly code: VoiceSpeechErrorCode) {
    super(errorText[code]);
    this.name = "VoiceSpeechError";
  }
}

export type RecognitionOptions = {
  language: string;
  maxSeconds?: number;
  onListening?: () => void;
  onSpeaking?: () => void;
  onSpeechEnd?: () => void;
  onInterim?: (text: string) => void;
};

export type RecordingOptions = {
  maxSeconds?: number;
  onListening?: () => void;
  onLevel?: (level: number) => void;
};

export type SynthesisOptions = {
  language: string;
  rate: number;
  voiceURI?: string;
  pitch?: number;
  onStart?: () => void;
};

type ResultEvent = {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
};

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((event: ResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type Capture = { finish(): void; abort(): void };
let microphoneOwner: symbol | null = null;

function browserRecognition() {
  if (typeof window === "undefined") return undefined;
  const browser = window as Window & {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

function synthesizer() {
  return typeof window === "undefined" ? undefined : window.speechSynthesis;
}

function captureSeconds(requested = 30) {
  return Number.isFinite(requested) ? Math.min(30, Math.max(1, requested)) : 30;
}

function speechError(code: string): VoiceSpeechError {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
    case "NotAllowedError":
    case "SecurityError":
      return new VoiceSpeechError("permission");
    case "audio-capture":
    case "NotFoundError":
    case "NotReadableError":
      return new VoiceSpeechError("microphone");
    case "aborted":
      return new VoiceSpeechError("aborted");
    case "network":
    case "no-speech":
      return new VoiceSpeechError(code);
    case "language-not-supported":
      return new VoiceSpeechError("unsupported");
    default:
      return new VoiceSpeechError("recording");
  }
}

function recordingError(error: unknown): VoiceSpeechError {
  if (
    error &&
    typeof error === "object" &&
    "name" in error &&
    typeof error.name === "string"
  ) {
    return speechError(error.name);
  }
  return new VoiceSpeechError("recording");
}

function recordingContext(): AudioContext {
  try {
    return new AudioContext({ sampleRate: SAMPLE_RATE });
  } catch (error) {
    // Some devices can only open their default hardware sample rate.
    if (
      error &&
      typeof error === "object" &&
      "name" in error &&
      error.name === "NotSupportedError"
    ) {
      return new AudioContext();
    }
    throw error;
  }
}

/** Encode signed little-endian 16 kHz mono PCM from the Web Audio context rate. */
export function encodeVoicePcm(
  samples: Float32Array,
  actualRate: number,
): ArrayBuffer {
  const resultLength = Math.min(
    SAMPLE_RATE * 30,
    Math.floor((samples.length * SAMPLE_RATE) / actualRate),
  );
  const data = new DataView(new ArrayBuffer(resultLength * 2));
  for (let i = 0; i < resultLength; i++) {
    const offset = (i * actualRate) / SAMPLE_RATE;
    const left = Math.floor(offset);
    const fraction = offset - left;
    const value =
      samples[left] * (1 - fraction) +
      samples[Math.min(left + 1, samples.length - 1)] * fraction;
    const clipped = Math.max(-1, Math.min(1, value));
    data.setInt16(i * 2, clipped * (clipped < 0 ? 32768 : 32767), true);
  }
  return data.buffer as ArrayBuffer;
}

/** Encode bounded mono PCM as WAV. Capture uses the Web Audio context's actual rate. */
export function encodeVoiceWave(
  samples: Float32Array,
  actualRate: number,
): Blob {
  const pcm = encodeVoicePcm(samples, actualRate);
  const data = new DataView(new ArrayBuffer(44));
  const marker = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++)
      data.setUint8(offset + i, value.charCodeAt(i));
  };
  marker(0, "RIFF");
  data.setUint32(4, 36 + pcm.byteLength, true);
  marker(8, "WAVE");
  marker(12, "fmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, SAMPLE_RATE, true);
  data.setUint32(28, SAMPLE_RATE * 2, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  marker(36, "data");
  data.setUint32(40, pcm.byteLength, true);
  return new Blob([data.buffer, pcm], { type: "audio/wav" });
}

export class VoiceSpeech {
  private readonly microphoneToken = Symbol("voice-input");
  private capture: Capture | null = null;
  private interruptSpeech: (() => void) | null = null;
  private playback = 0;
  private interruptionToken: symbol | null = null;
  private stopMonitoring: (() => void) | null = null;

  supportsRecognition(): boolean {
    return Boolean(browserRecognition());
  }

  supportsRecording(): boolean {
    return (
      typeof window !== "undefined" &&
      typeof AudioContext !== "undefined" &&
      "audioWorklet" in AudioContext.prototype &&
      typeof AudioWorkletNode !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia)
    );
  }

  voices(): SpeechSynthesisVoice[] {
    return synthesizer()?.getVoices() ?? [];
  }

  onVoicesChanged(listener: () => void): () => void {
    const synth = synthesizer();
    synth?.addEventListener("voiceschanged", listener);
    return () => synth?.removeEventListener("voiceschanged", listener);
  }

  monitorForInterruption(
    onSpeech: () => void,
    onLevel: (level: number) => void,
  ): void {
    if (
      microphoneOwner ||
      !this.supportsRecognition() ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof AudioContext === "undefined"
    )
      return;
    const token = Symbol("interruption-monitor");
    microphoneOwner = this.interruptionToken = token;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let frame = 0;
    let stopped = false;
    let awaitingPermission = true;
    const release = () => {
      if (microphoneOwner === token) microphoneOwner = null;
    };
    const stop = () => {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(frame);
      source?.disconnect();
      stream?.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      if (context) void context.close().catch(() => undefined);
      if (!awaitingPermission) release();
      this.interruptionToken = null;
      this.stopMonitoring = null;
      onLevel(0);
    };
    this.stopMonitoring = stop;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        awaitingPermission = false;
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop());
          release();
          return;
        }
        const track = stream.getAudioTracks()[0];
        if (!track?.getSettings().echoCancellation) {
          stop();
          return;
        }
        track.onended = stop;
        context = recordingContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        source = context.createMediaStreamSource(stream);
        source.connect(analyser);
        await context.resume();
        if (stopped) return;
        const buffer = new Float32Array(analyser.fftSize);
        const gate = new VoiceActivityGate();
        let last = 0;
        const tick = (at: number) => {
          if (stopped) return;
          if (at - last >= 40) {
            last = at;
            analyser.getFloatTimeDomainData(buffer);
            const sample = gate.sample(buffer, at);
            onLevel(sample.level);
            if (sample.detected) {
              stop();
              onSpeech();
              return;
            }
          }
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      } catch {
        awaitingPermission = false;
        stop();
        release();
      }
    })();
  }

  endInterruptionMonitor(): void {
    this.stopMonitoring?.();
  }

  private claimMicrophone() {
    if (microphoneOwner || this.interruptSpeech || synthesizer()?.speaking) {
      throw new VoiceSpeechError("busy");
    }
    microphoneOwner = this.microphoneToken;
  }

  private releaseMicrophone() {
    this.capture = null;
    if (microphoneOwner === this.microphoneToken) microphoneOwner = null;
  }

  async recognize(options: RecognitionOptions): Promise<string> {
    const RecognitionType = browserRecognition();
    if (!RecognitionType) throw new VoiceSpeechError("unsupported");
    this.claimMicrophone();

    return new Promise((resolve, reject) => {
      let recognition: Recognition;
      try {
        recognition = new RecognitionType();
      } catch {
        this.releaseMicrophone();
        reject(new VoiceSpeechError("unsupported"));
        return;
      }
      let finished = false;
      let stopping = false;
      let quietTimer: ReturnType<typeof setTimeout> | undefined;
      let endTimer: ReturnType<typeof setTimeout> | undefined;
      const finalSegments = new Map<number, string>();

      const complete = (error?: VoiceSpeechError, hardStop = false) => {
        if (finished) return;
        finished = true;
        clearTimeout(maximumTimer);
        clearTimeout(quietTimer);
        clearTimeout(endTimer);
        recognition.onstart =
          recognition.onspeechstart =
          recognition.onspeechend =
            null;
        recognition.onresult = recognition.onerror = recognition.onend = null;
        if (hardStop) {
          try {
            recognition.abort();
          } catch {
            /* Already stopped. */
          }
        }
        this.releaseMicrophone();
        if (error) reject(error);
        else resolve([...finalSegments.values()].join(" ").trim());
      };

      const finish = () => {
        if (stopping || finished) return;
        stopping = true;
        clearTimeout(quietTimer);
        endTimer = setTimeout(() => complete(undefined, true), FINISH_GRACE_MS);
        try {
          recognition.stop();
        } catch {
          complete(undefined, true);
        }
      };

      recognition.lang = options.language;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.onstart = () => {
        if (stopping || finished) return;
        quietTimer = setTimeout(
          () => complete(new VoiceSpeechError("no-speech"), true),
          NO_SPEECH_MS,
        );
        options.onListening?.();
      };
      recognition.onspeechstart = () => {
        clearTimeout(quietTimer);
        options.onSpeaking?.();
      };
      recognition.onspeechend = () => {
        options.onSpeechEnd?.();
        finish();
      };
      recognition.onresult = ({ resultIndex, results }) => {
        const interim: string[] = [];
        for (let i = resultIndex; i < results.length; i++) {
          const result = results[i];
          if (result.isFinal) finalSegments.set(i, result[0].transcript.trim());
          else interim.push(result[0].transcript);
        }
        if (interim.length) {
          clearTimeout(quietTimer);
          options.onInterim?.(interim.join(" ").trim());
        }
        if (finalSegments.size && !interim.length) finish();
      };
      recognition.onerror = ({ error }) => {
        complete(
          stopping && finalSegments.size ? undefined : speechError(error),
          true,
        );
      };
      recognition.onend = () => complete();
      this.capture = {
        finish,
        abort: () => complete(new VoiceSpeechError("aborted"), true),
      };
      const maximumTimer = setTimeout(
        finish,
        captureSeconds(options.maxSeconds) * 1_000,
      );
      try {
        recognition.start();
      } catch (error) {
        complete(recordingError(error), true);
      }
    });
  }

  async record(options: RecordingOptions): Promise<Blob> {
    if (!this.supportsRecording()) throw new VoiceSpeechError("unsupported");
    this.claimMicrophone();

    return new Promise((resolve, reject) => {
      let context: AudioContext;
      try {
        context = recordingContext();
      } catch {
        this.releaseMicrophone();
        reject(new VoiceSpeechError("recording"));
        return;
      }
      const seconds = captureSeconds(options.maxSeconds);
      const buffer = new Float32Array(Math.floor(context.sampleRate * seconds));
      let count = 0;
      let closed = false;
      let recording: MediaStream | undefined;
      let source: MediaStreamAudioSourceNode | undefined;
      let processor: AudioWorkletNode | undefined;
      let silencer: GainNode | undefined;
      let maxTimer: ReturnType<typeof setTimeout> | undefined;
      let finishTimer: ReturnType<typeof setTimeout> | undefined;
      let finishRequested = false;
      let permissionPending = true;

      const stopTracks = () =>
        recording?.getTracks().forEach((track) => {
          track.onended = null;
          track.stop();
        });
      const complete = (error?: VoiceSpeechError) => {
        if (closed) return;
        closed = true;
        clearTimeout(maxTimer);
        clearTimeout(finishTimer);
        if (source) source.disconnect();
        if (processor) {
          processor.port.onmessage = null;
          processor.port.close();
          processor.disconnect();
        }
        silencer?.disconnect();
        stopTracks();
        void context.close().catch(() => undefined);
        // Permission prompts are controlled by the browser. Reject now and discard late tracks.
        if (!permissionPending) this.releaseMicrophone();
        else this.capture = null;
        options.onLevel?.(0);
        if (error) reject(error);
        else if (!count) reject(new VoiceSpeechError("no-speech"));
        else
          resolve(
            encodeVoiceWave(buffer.subarray(0, count), context.sampleRate),
          );
      };

      const finish = () => {
        if (closed || finishRequested) return;
        finishRequested = true;
        stopTracks();
        if (!processor) {
          complete(new VoiceSpeechError("no-speech"));
          return;
        }
        finishTimer = setTimeout(() => complete(), FINISH_GRACE_MS);
        processor.port.postMessage("flush");
      };
      this.capture = {
        finish,
        abort: () => complete(new VoiceSpeechError("aborted")),
      };

      const resume = context.resume();
      // Observe a rejected resume immediately while the device prompt is open.
      void resume.catch(() => undefined);
      const start = async () => {
        try {
          recording = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
          });
        } catch (error) {
          permissionPending = false;
          if (closed) this.releaseMicrophone();
          else complete(recordingError(error));
          return;
        }
        permissionPending = false;
        if (closed) {
          stopTracks();
          this.releaseMicrophone();
          return;
        }
        recording.getAudioTracks().forEach((track) => {
          track.onended = () => complete(new VoiceSpeechError("microphone"));
        });
        try {
          await resume;
          await context.audioWorklet.addModule("/ori-voice-pcm.js");
          if (closed) return;
          source = context.createMediaStreamSource(recording);
          processor = new AudioWorkletNode(context, "ori-voice-pcm");
          silencer = context.createGain();
          silencer.gain.value = 0;
          source
            .connect(processor)
            .connect(silencer)
            .connect(context.destination);
          processor.port.onmessage = ({
            data,
          }: MessageEvent<Float32Array | "flushed">) => {
            if (closed) return;
            if (data === "flushed") {
              complete();
              return;
            }
            const available = Math.min(data.length, buffer.length - count);
            buffer.set(data.subarray(0, available), count);
            count += available;
            if (options.onLevel && !finishRequested) {
              const energy = data.reduce(
                (sum, sample) => sum + sample * sample,
                0,
              );
              options.onLevel(Math.min(1, Math.sqrt(energy / data.length) * 4));
            }
            if (count === buffer.length) finish();
          };
          maxTimer = setTimeout(finish, seconds * 1_000);
          options.onListening?.();
        } catch {
          complete(new VoiceSpeechError("recording"));
        }
      };
      void start();
    });
  }

  async speak(text: string, options: SynthesisOptions): Promise<void> {
    if (!text.trim()) return;
    const synth = synthesizer();
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") {
      throw new VoiceSpeechError("unsupported");
    }
    if (microphoneOwner && microphoneOwner !== this.interruptionToken)
      throw new VoiceSpeechError("busy");
    this.stopSpeaking();
    const generation = this.playback;
    const sentences = spokenSentences(text, options.language);
    for (let index = 0; index < sentences.length; index++) {
      if (generation !== this.playback) throw new VoiceSpeechError("aborted");
      await this.speakSentence(synth, sentences[index], options, index === 0);
    }
  }

  private speakSentence(
    synth: SpeechSynthesis,
    text: string,
    options: SynthesisOptions,
    first: boolean,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      let done = false;
      const utterance = new SpeechSynthesisUtterance(text.slice(0, 1_500));
      utterance.lang = options.language;
      utterance.rate = Number.isFinite(options.rate)
        ? Math.min(2, Math.max(0.5, options.rate))
        : 1;
      utterance.pitch =
        options.pitch !== undefined && Number.isFinite(options.pitch)
          ? Math.max(0.5, Math.min(1.5, options.pitch))
          : 1;
      const voice = chooseVoice(
        this.voices(),
        options.language,
        options.voiceURI,
      );
      if (voice) utterance.voice = voice;
      const timer = setTimeout(
        () => settle(new VoiceSpeechError("timeout"), true),
        90_000,
      );
      const settle = (error?: VoiceSpeechError, cancel = false) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        utterance.onstart = utterance.onend = utterance.onerror = null;
        this.interruptSpeech = null;
        if (cancel) synth.cancel();
        if (error) reject(error);
        else resolve();
      };

      this.interruptSpeech = () =>
        settle(new VoiceSpeechError("aborted"), true);
      utterance.onstart = first && options.onStart ? options.onStart : null;
      utterance.onend = () => settle();
      utterance.onerror = () => settle(new VoiceSpeechError("synthesis"));
      try {
        synth.speak(utterance);
      } catch {
        settle(new VoiceSpeechError("synthesis"));
      }
    });
  }

  finishListening(): void {
    this.capture?.finish();
  }

  stopSpeaking(): void {
    this.playback++;
    this.interruptSpeech?.();
  }

  cancel(): void {
    this.endInterruptionMonitor();
    this.capture?.abort();
    this.stopSpeaking();
  }
}
