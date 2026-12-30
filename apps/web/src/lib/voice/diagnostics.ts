export type VoiceTrace = {
  provider: "typed" | "browser" | "groq-wav";
  started: number;
  speechEnd?: number;
  recognized?: number;
  routingMs?: number;
  routedAt?: number;
  backend?: { operation: string; started: number; finished?: number }[];
  processingMs?: number;
  firstAiDeltaMs?: number;
  ttsStartMs?: number;
  playbackStarted?: number;
  playbackFinished?: number;
  completed?: number;
  intent?: string;
  tool?: string;
  transcript?: string;
  error?: string;
};

export const diagnosticsAvailable = process.env.NODE_ENV === "development";

export async function timeVoiceRequest<T>(
  trace: VoiceTrace | undefined,
  operation: string,
  request: () => Promise<T>,
): Promise<T> {
  if (!trace) return request();
  const span: NonNullable<VoiceTrace["backend"]>[number] = {
    operation,
    started: performance.now(),
  };
  (trace.backend ??= []).push(span);
  try {
    return await request();
  } finally {
    span.finished = performance.now();
  }
}
