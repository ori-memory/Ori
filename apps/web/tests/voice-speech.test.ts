import { VoiceSpeech, encodeVoiceWave } from "@/lib/voice/speech";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };

class FakeRecognition {
  static current: FakeRecognition;
  lang = "";
  continuous = true;
  interimResults = false;
  maxAlternatives = 0;
  onstart: (() => void) | null = null;
  onspeechstart: (() => void) | null = null;
  onspeechend: (() => void) | null = null;
  onresult:
    | ((event: { resultIndex: number; results: RecognitionResult[] }) => void)
    | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn(() => this.onstart?.());
  stop = vi.fn();
  abort = vi.fn();

  constructor() {
    FakeRecognition.current = this;
  }

  result(text: string, final: boolean) {
    this.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: final, 0: { transcript: text } }],
    });
  }
}

class FakeUtterance {
  voice: SpeechSynthesisVoice | null = null;
  lang = "";
  rate = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(public text: string) {}
}

class FakeAudioWorklet {
  static current: FakeAudioWorklet;
  port = {
    onmessage: null as
      ((event: { data: Float32Array | "flushed" }) => void) | null,
    close: vi.fn(),
    postMessage: vi.fn(),
  };
  connect = vi.fn((node: unknown) => node);
  disconnect = vi.fn();

  constructor() {
    FakeAudioWorklet.current = this;
  }
}

class FakeAudioContext {
  static last: FakeAudioContext;
  sampleRate = 16_000;
  destination = {};
  resume = vi.fn(async () => undefined);
  close = vi.fn(async () => undefined);
  addModule = vi.fn(async () => undefined);
  source = { connect: vi.fn((node: unknown) => node), disconnect: vi.fn() };
  gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };

  constructor() {
    FakeAudioContext.last = this;
  }

  get audioWorklet() {
    return { addModule: this.addModule };
  }

  createMediaStreamSource() {
    return this.source;
  }

  createGain() {
    return this.gain;
  }
}

function wavBytes(blob: Blob): Promise<DataView> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new DataView(reader.result as ArrayBuffer));
    reader.onerror = reject;
    reader.readAsArrayBuffer(blob);
  });
}

let speech: VoiceSpeech;
const indianEnglish = { language: "en-IN" };

beforeEach(() => {
  speech = new VoiceSpeech();
});

afterEach(() => {
  speech.cancel();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Browser recognition", () => {
  it("reports unavailable speech on unsupported browsers", async () => {
    vi.stubGlobal("SpeechRecognition", undefined);
    vi.stubGlobal("webkitSpeechRecognition", undefined);
    expect(speech.supportsRecognition()).toBe(false);
    await expect(speech.recognize(indianEnglish)).rejects.toMatchObject({
      code: "unsupported",
    });
  });

  it("reports interim text, resolves only final text, and ignores late duplicate events", async () => {
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);
    const onInterim = vi.fn();
    const onListening = vi.fn();
    const onSpeaking = vi.fn();
    const result = speech.recognize({
      ...indianEnglish,
      onListening,
      onSpeaking,
      onInterim,
    });
    const recognition = FakeRecognition.current;
    expect(onListening).toHaveBeenCalledOnce();
    expect(recognition.lang).toBe("en-IN");
    expect(recognition.continuous).toBe(false);
    expect(recognition.interimResults).toBe(true);
    recognition.onspeechstart?.();
    expect(onSpeaking).toHaveBeenCalledOnce();
    recognition.result("show", false);
    expect(onInterim).toHaveBeenCalledWith("show");
    recognition.result("  show my tasks  ", true);
    recognition.result("  show my tasks  ", true);
    expect(recognition.stop).toHaveBeenCalledOnce();
    recognition.onend?.();
    recognition.result("late final", true);
    await expect(result).resolves.toBe("show my tasks");
    expect(recognition.start).toHaveBeenCalledOnce();
  });

  it.each([
    ["not-allowed", "permission"],
    ["audio-capture", "microphone"],
    ["network", "network"],
    ["language-not-supported", "unsupported"],
  ])(
    "maps %s to %s and releases the recognition instance",
    async (error, code) => {
      vi.stubGlobal("SpeechRecognition", FakeRecognition);
      const result = speech.recognize(indianEnglish);
      const recognition = FakeRecognition.current;
      recognition.onerror?.({ error });
      await expect(result).rejects.toMatchObject({ code });
      expect(recognition.abort).toHaveBeenCalledOnce();
      expect(recognition.onresult).toBeNull();
    },
  );

  it("separates empty transcription and permission failure", async () => {
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const result = speech.recognize(indianEnglish);
    FakeRecognition.current.onend?.();
    await expect(result).resolves.toBe("");
  });

  it("aborts on silence without scheduling a new recognition", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const result = speech.recognize(indianEnglish);
    const expected = expect(result).rejects.toMatchObject({
      code: "no-speech",
    });
    vi.advanceTimersByTime(8_000);
    await expected;
    expect(FakeRecognition.current.abort).toHaveBeenCalledOnce();
    expect(FakeRecognition.current.start).toHaveBeenCalledOnce();
  });

  it("allows only one microphone and tears down a canceled turn", async () => {
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const other = new VoiceSpeech();
    const result = speech.recognize(indianEnglish);
    await expect(other.recognize(indianEnglish)).rejects.toMatchObject({
      code: "busy",
    });
    speech.cancel();
    await expect(result).rejects.toMatchObject({ code: "aborted" });
    const next = other.recognize(indianEnglish);
    FakeRecognition.current.onend?.();
    await expect(next).resolves.toBe("");
  });

  it("closes the capture if the browser never acknowledges stop", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const result = speech.recognize({ ...indianEnglish, maxSeconds: 2 });
    FakeRecognition.current.onspeechstart?.();
    vi.advanceTimersByTime(2_700);
    await expect(result).resolves.toBe("");
    expect(FakeRecognition.current.stop).toHaveBeenCalledOnce();
    expect(FakeRecognition.current.abort).toHaveBeenCalledOnce();
  });
});

describe("Browser synthesis", () => {
  const voice = { lang: "hi-IN", voiceURI: "hindi" };
  function stubSpeech() {
    const synth = {
      getVoices: () => [voice],
      speak: vi.fn<(utterance: FakeUtterance) => void>(),
      cancel: vi.fn(),
      speaking: false,
    };
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    vi.stubGlobal("speechSynthesis", synth);
    return synth;
  }

  it("uses a matching local voice and caps the requested rate", async () => {
    const synth = stubSpeech();
    const result = speech.speak("सुनिए", { language: "hi-IN", rate: 3 });
    const utterance = synth.speak.mock.calls[0][0];
    expect(utterance).toMatchObject({ voice, lang: "hi-IN", rate: 2 });
    utterance.onend?.();
    await expect(result).resolves.toBeUndefined();
  });

  it("surfaces synthesis failure and preserves text for callers", async () => {
    const synth = stubSpeech();
    const result = speech.speak("Time to read", { language: "en-IN", rate: 1 });
    synth.speak.mock.calls[0][0].onerror?.();
    await expect(result).rejects.toMatchObject({ code: "synthesis" });
  });

  it("blocks the microphone until playback is interrupted", async () => {
    const synth = stubSpeech();
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const result = speech.speak("A response", { language: "en-IN", rate: 1 });
    await expect(speech.recognize(indianEnglish)).rejects.toMatchObject({
      code: "busy",
    });
    speech.stopSpeaking();
    await expect(result).rejects.toMatchObject({ code: "aborted" });
    expect(synth.cancel).toHaveBeenCalledOnce();
    const next = speech.recognize(indianEnglish);
    FakeRecognition.current.onend?.();
    await expect(next).resolves.toBe("");
  });
});

describe("Opt-in recording", () => {
  const stop = vi.fn();
  const track = { stop, onended: null as (() => void) | null };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };

  function stubRecording(getUserMedia = vi.fn(async () => stream)) {
    stop.mockClear();
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("AudioWorkletNode", FakeAudioWorklet);
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    return getUserMedia;
  }

  it("encodes PCM samples in a bounded 16 kHz RIFF WAV", async () => {
    const blob = encodeVoiceWave(new Float32Array([-2, 2, 0, 0]), 32_000);
    const bytes = await wavBytes(blob);
    expect(blob.type).toBe("audio/wav");
    expect(bytes.getUint32(0)).toBe(0x52494646);
    expect(bytes.getUint32(24, true)).toBe(16_000);
    expect(bytes.getUint16(22, true)).toBe(1);
    expect(bytes.getUint16(34, true)).toBe(16);
    expect(bytes.getUint32(40, true)).toBe(4);
    expect(bytes.getInt16(44, true)).toBe(-32768);
    expect(bytes.getInt16(46, true)).toBe(0);
  });

  it("captures measured levels, releases tracks, and flushes the remaining audio", async () => {
    const getUserMedia = stubRecording();
    const onListening = vi.fn();
    const onLevel = vi.fn();
    expect(speech.supportsRecording()).toBe(true);
    const result = speech.record({ onListening, onLevel });
    await vi.waitFor(() => expect(onListening).toHaveBeenCalledOnce());
    expect(getUserMedia).toHaveBeenCalledOnce();
    const worklet = FakeAudioWorklet.current;
    expect(FakeAudioContext.last.gain.gain.value).toBe(0);
    worklet.port.onmessage?.({ data: new Float32Array([0.25, 0.25]) });
    expect(onLevel).toHaveBeenLastCalledWith(1);
    speech.finishListening();
    expect(stop).toHaveBeenCalled();
    expect(worklet.port.postMessage).toHaveBeenCalledWith("flush");
    worklet.port.onmessage?.({ data: "flushed" });
    expect((await result).size).toBe(48);
    expect(FakeAudioContext.last.close).toHaveBeenCalledOnce();
    expect(worklet.port.close).toHaveBeenCalledOnce();
    expect(onLevel).toHaveBeenLastCalledWith(0);
  });

  it("maps denied recording permission to a usable error", async () => {
    stubRecording(
      vi.fn(async () => {
        throw new DOMException("private details", "NotAllowedError");
      }),
    );
    await expect(speech.record({})).rejects.toMatchObject({
      code: "permission",
    });
    expect(FakeAudioContext.last.close).toHaveBeenCalledOnce();
  });

  it("releases the worklet and buffers when permission is revoked during capture", async () => {
    stubRecording();
    const onListening = vi.fn();
    const result = speech.record({ onListening });
    await vi.waitFor(() => expect(onListening).toHaveBeenCalledOnce());
    const rejection = expect(result).rejects.toMatchObject({
      code: "microphone",
    });
    track.onended?.();
    await rejection;
    expect(stop).toHaveBeenCalledOnce();
    expect(FakeAudioContext.last.close).toHaveBeenCalledOnce();
    expect(FakeAudioWorklet.current.port.close).toHaveBeenCalledOnce();
  });

  it("discards a device stream when permission arrives after cancellation", async () => {
    let allow!: (value: typeof stream) => void;
    const getUserMedia = stubRecording(
      vi.fn(
        () =>
          new Promise((resolve) => {
            allow = resolve;
          }),
      ),
    );
    const result = speech.record({});
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());
    speech.cancel();
    await expect(result).rejects.toMatchObject({ code: "aborted" });
    expect(FakeAudioContext.last.close).toHaveBeenCalledOnce();
    allow(stream);
    await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
    expect(FakeAudioContext.last.addModule).not.toHaveBeenCalled();
  });
});
