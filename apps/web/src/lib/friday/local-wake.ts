type WakeOptions = { langs: string[]; processLocally: true };
type LocalRecognition = {
  processLocally: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((event: {
        results: ArrayLike<ArrayLike<{ transcript: string }>>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  abort: () => void;
};
type WakeConstructor = {
  new (): LocalRecognition;
  available?: (options: WakeOptions) => Promise<string>;
  install?: (options: WakeOptions) => Promise<boolean>;
};

function getLocalEngine(language: string) {
  const browser = window as unknown as {
    SpeechRecognition?: WakeConstructor;
    webkitSpeechRecognition?: WakeConstructor;
  };
  const engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const options: WakeOptions = { langs: [language], processLocally: true };
  return { engine, options };
}

export async function installLocalWakeLanguage(language: string) {
  const { engine, options } = getLocalEngine(language);
  try {
    return (await engine?.install?.(options)) ?? false;
  } catch {
    return false;
  }
}

function normalize(text: string) {
  return text
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim();
}

export async function detectLocalWake(
  phrase: string,
  language: string,
  signal: AbortSignal,
): Promise<"matched" | "unmatched" | "unavailable" | "downloadable"> {
  const { engine, options } = getLocalEngine(language);
  const availability = await engine
    ?.available?.(options)
    .catch(() => undefined);
  if (signal.aborted) return "unmatched";
  if (!engine || availability !== "available")
    return availability === "downloadable" ? "downloadable" : "unavailable";
  const recognition = new engine();
  if (!("processLocally" in recognition)) return "unavailable";
  recognition.processLocally = true;
  recognition.lang = language;
  recognition.interimResults = false;
  recognition.continuous = true;
  return new Promise((resolve) => {
    let done = false;
    const finish = (result: "matched" | "unmatched" | "unavailable") => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      recognition.onresult = recognition.onend = recognition.onerror = null;
      try {
        recognition.abort();
      } catch {
        // The browser may have already released recognition.
      }
      resolve(result);
    };
    const cancel = () => finish("unmatched");
    const timeout = setTimeout(cancel, 10_000);
    signal.addEventListener("abort", cancel, { once: true });
    recognition.onresult = (event) => {
      if (
        Array.from(event.results).some(
          (result) =>
            normalize(result[0]?.transcript ?? "") === normalize(phrase),
        )
      ) {
        finish("matched");
      }
    };
    recognition.onend = cancel;
    recognition.onerror = () => finish("unavailable");
    try {
      recognition.start();
    } catch {
      finish("unavailable");
    }
  });
}
