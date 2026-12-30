/** Keep the full transcript visible while speaking a bounded, readable excerpt. */
export function spokenSentences(input: string, language: string): string[] {
  const clean = input
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/gu, "$1")
    .replace(/https?:\/\/\S+/gu, "")
    .replace(/^[\t ]*(?:[-*•]|\d+\.)[\t ]+/gmu, "")
    .replace(/[*_#`~]/gu, "")
    .replace(/\n+/gu, ". ")
    .replace(
      /(\d{4})-(\d\d)-(\d\d)T\d\d:\d\d(?::\d\d)?(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)/gu,
      (iso) => {
        const date = new Date(iso);
        return Number.isFinite(+date)
          ? date.toLocaleString(language, {
              dateStyle: "long",
              timeStyle: "short",
            })
          : iso;
      },
    )
    .replace(/\s+/gu, " ")
    .trim();
  const chunks =
    clean.match(/.{1,200}?(?:[.!?।](?=\s|$)|$)|.{1,200}(?:\s|$)/gu) ?? [];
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
