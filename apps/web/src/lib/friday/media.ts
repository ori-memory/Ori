import { encodeVoicePcm } from "@/lib/voice/speech";

export function decodeFridayAudio(encoded: string): Float32Array<ArrayBuffer> {
  const raw = atob(encoded);
  const samples = new Float32Array(Math.floor(raw.length / 2));
  for (let index = 0; index < samples.length; index++) {
    const pcm =
      raw.charCodeAt(index * 2) | (raw.charCodeAt(index * 2 + 1) << 8);
    samples[index] = (pcm >= 32768 ? pcm - 65536 : pcm) / 32768;
  }
  return samples;
}

export class FridayPlayback {
  private readonly context = new AudioContext();
  private readonly scheduled = new Set<AudioBufferSourceNode>();
  private nextStart = 0;

  async unlock() {
    await this.context.resume();
  }

  enqueue(encoded: string) {
    const samples = decodeFridayAudio(encoded);
    if (!samples.length || this.context.state === "closed") return;
    const buffer = this.context.createBuffer(1, samples.length, 24000);
    buffer.copyToChannel(samples, 0);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    source.onended = () => {
      source.disconnect();
      this.scheduled.delete(source);
    };
    const start = Math.max(this.context.currentTime, this.nextStart);
    if (start - this.context.currentTime > 20) return source.disconnect();
    source.start(start);
    this.scheduled.add(source);
    this.nextStart = start + buffer.duration;
  }

  stop() {
    for (const source of this.scheduled) source.stop();
    this.scheduled.clear();
    this.nextStart = 0;
  }

  close() {
    this.stop();
    void this.context.close().catch(() => undefined);
  }
}

export async function startFridayMic(
  signal: AbortSignal,
  frame: (encoded: string, level: number) => void,
  ended: () => void,
) {
  const context = new AudioContext();
  let stream: MediaStream | undefined;
  let processor: AudioWorkletNode | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const stopTracks = () => stream?.getTracks().forEach((track) => track.stop());
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    stopTracks();
    processor?.port.close();
    signal.removeEventListener("abort", cleanup);
    void context.close().catch(() => undefined);
  };
  signal.addEventListener("abort", cleanup, { once: true });
  const ready = context.resume();
  void ready.catch(() => undefined);
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1,
      },
    });
    if (signal.aborted) {
      stopTracks();
      signal.throwIfAborted();
    }
    await ready;
    await context.audioWorklet.addModule("/ori-voice-pcm.js");
    signal.throwIfAborted();
    const source = context.createMediaStreamSource(stream);
    processor = new AudioWorkletNode(context, "ori-voice-pcm");
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(processor).connect(mute).connect(context.destination);
    const finish = () => {
      if (closed) return;
      cleanup();
      ended();
    };
    let stopping = false;
    const stop = () => {
      if (closed || stopping) return;
      stopping = true;
      stopTracks();
      processor?.port.postMessage("flush");
      timer = setTimeout(finish, 150);
    };
    processor.port.onmessage = ({
      data,
    }: MessageEvent<Float32Array | "flushed">) => {
      if (closed) return;
      if (data === "flushed") return finish();
      const pcm = new Uint8Array(encodeVoicePcm(data, context.sampleRate));
      if (pcm.length) {
        const energy = data.reduce((sum, sample) => sum + sample * sample, 0);
        frame(
          btoa(String.fromCharCode(...pcm)),
          Math.min(1, 4 * Math.sqrt(energy / data.length)),
        );
      }
    };
    stream
      .getAudioTracks()
      .forEach((track) =>
        track.addEventListener("ended", stop, { once: true }),
      );
    return stop;
  } catch (error) {
    cleanup();
    throw error;
  }
}

export function readScreenFrame(video: HTMLVideoElement): string | undefined {
  if (!video.videoWidth || !video.videoHeight) return;
  const scale = Math.min(
    1,
    640 / Math.max(video.videoWidth, video.videoHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  const jpg = canvas.toDataURL("image/jpeg", 0.65).split(",")[1];
  if (jpg && jpg.length <= 180000) return jpg;
}
