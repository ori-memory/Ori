export function spokenDate(
  date: Date,
  language: string,
  now = new Date(),
): string {
  if (language.startsWith("en")) {
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const day = date.toDateString();
    const relative =
      day === now.toDateString()
        ? "today"
        : day === tomorrow.toDateString()
          ? "tomorrow"
          : null;
    if (relative)
      return `${relative} at ${date.toLocaleTimeString(language, { timeStyle: "short" })}`;
  }
  return date.toLocaleString(language, {
    dateStyle: "long",
    timeStyle: "short",
  });
}

/** Keep the full transcript visible while speaking a bounded, readable excerpt. */
export function spokenSentences(input: string, language: string): string[] {
  const clean = input
    .replace(/```[\s\S]*?(?:```|$)/gu, "")
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/gu, "$1")
    .replace(/https?:\/\/\S+/gu, "")
    .replace(/\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/giu, "")
    .replace(/^[\t ]*(?:[-*•]|\d+\.)[\t ]+/gmu, "")
    .replace(/[*_#`~]/gu, "")
    .replace(/([^.!?।\s])\s*\n+/gu, "$1. ")
    .replace(
      /(\d{4})-(\d\d)-(\d\d)T\d\d:\d\d(?::\d\d)?(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)/gu,
      (iso) => {
        const date = new Date(iso);
        return Number.isFinite(+date) ? spokenDate(date, language) : "";
      },
    )
    .replace(/\s+/gu, " ")
    .trim();
  const sentences =
    typeof Intl.Segmenter === "function"
      ? Array.from(
          new Intl.Segmenter(language, { granularity: "sentence" }).segment(
            clean,
          ),
          ({ segment }) => segment,
        )
      : clean.split(/(?<=[.!?।])\s+/u);
  const chunks = sentences.flatMap(
    (sentence) => sentence.match(/.{1,200}(?:\s|$)|.{1,200}/gu) ?? [],
  );
  const result: string[] = [];
  let remaining = 460;
  for (const chunk of chunks) {
    const sentence = chunk.trim();
    if (!sentence) continue;
    if (result.length >= 3 || sentence.length > remaining) break;
    result.push(sentence);
    remaining -= sentence.length;
  }
  return result.length ? result : clean ? [clean.slice(0, 200)] : [];
}

export function chooseVoice(
  voices: SpeechSynthesisVoice[],
  language: string,
  preferred?: string,
) {
  const locale = language.toLowerCase();
  const family = locale.split("-")[0];
  const specific = voices.find((voice) => voice.voiceURI === preferred);
  const match = (voice: SpeechSynthesisVoice) =>
    voice.lang.toLowerCase() === locale;
  const similar = (voice: SpeechSynthesisVoice) =>
    voice.lang.toLowerCase().split("-")[0] === family;
  return (
    specific ??
    voices.find((voice) => voice.localService && match(voice)) ??
    voices.find(match) ??
    voices.find((voice) => voice.localService && similar(voice)) ??
    voices.find(similar)
  );
}
