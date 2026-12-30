export type VoiceTrace = {
  provider: "typed" | "browser" | "groq-wav";
  started: number;
  speechEnd?: number;
  recognized?: number;
  routingMs?: number;
  processingMs?: number;
  firstAiDeltaMs?: number;
  ttsStartMs?: number;
  completed?: number;
  intent?: string;
  tool?: string;
  transcript?: string;
  error?: string;
};

export const diagnosticsAvailable = process.env.NODE_ENV === "development";
