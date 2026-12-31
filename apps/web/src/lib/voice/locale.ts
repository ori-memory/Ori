import type { VoiceLanguage } from "./routing";

type Locale = "hi-IN" | "te-IN";
type Translation = { text: string; language: Locale; correction?: string };

const hindi = [
  ["मेरे लंबित काम दिखाओ", "show my pending tasks"],
  ["mere pending tasks dikhao", "show my pending tasks"],
  ["mera pending work dikhao", "show my pending tasks"],
  ["मेरे काम दिखाओ", "show my tasks"],
  ["mere tasks dikhao", "show my tasks"],
  ["आज के काम दिखाओ", "show my tasks due today"],
  ["aaj ke tasks dikhao", "show my tasks due today"],
  ["मेरे लक्ष्य दिखाओ", "show my goals"],
  ["mere goals dikhao", "show my goals"],
  ["इस हफ्ते के लक्ष्य क्या हैं", "show my goals due this week"],
  ["is hafte ke goals kya hain", "show my goals due this week"],
  ["नोट्स दिखाओ", "show my notes"],
  ["notes dikhao", "show my notes"],
  ["मेरे रिमाइंडर दिखाओ", "show my reminders"],
  ["mere reminders dikhao", "show my reminders"],
  ["आज के रिमाइंडर दिखाओ", "show my reminders today"],
  ["aaj ke reminders dikhao", "show my reminders today"],
  ["नोट्स खोलो", "open notes"],
  ["notes kholo", "open notes"],
  ["लक्ष्य खोलो", "open goals"],
  ["goals kholo", "open goals"],
  ["फिर से बोलो", "repeat that"],
  ["phir se bolo", "repeat that"],
  ["रद्द करो", "cancel action"],
  ["cancel karo", "cancel action"],
  ["कार्रवाई की पुष्टि करो", "confirm action"],
  ["action confirm karo", "confirm action"],
  ["settings open karo", "open voice settings"],
  ["नंबर दिखाओ", "show numbers"],
  ["number dikhao", "show numbers"],
  ["नंबर छिपाओ", "hide numbers"],
  ["peeche jao", "go back"],
  ["aage jao", "go forward"],
  ["form padho", "read the form"],
  ["form save karo", "save this"],
  ["बोलना बंद करो", "stop speaking"],
  ["bolna band karo", "stop speaking"],
  ["नया काम बनाओ", "create a task"],
  ["ek task banao", "create a task"],
] as const;
const telugu = [
  ["నా పెండింగ్ పనులు చూపించు", "show my pending tasks"],
  ["na pending tasks chupinchu", "show my pending tasks"],
  ["na pending tasks enti", "show my pending tasks"],
  ["na tasks anni chupinchu", "show my tasks"],
  ["ee task complete cheyyi", "complete this task"],
  ["నా పనులు చూపించు", "show my tasks"],
  ["na tasks chupinchu", "show my tasks"],
  ["ఈరోజు పనులు చూపించు", "show my tasks due today"],
  ["ivala tasks chupinchu", "show my tasks due today"],
  ["నా లక్ష్యాలు చూపించు", "show my goals"],
  ["na goals chupinchu", "show my goals"],
  ["ఈ వారం లక్ష్యాలు ఏంటి", "show my goals due this week"],
  ["ee week goals enti", "show my goals due this week"],
  ["నా నోట్స్ చూపించు", "show my notes"],
  ["na notes chupinchu", "show my notes"],
  ["నా రిమైండర్లు చూపించు", "show my reminders"],
  ["na reminders chupinchu", "show my reminders"],
  ["ఈరోజు రిమైండర్లు చూపించు", "show my reminders today"],
  ["ivala reminders chupinchu", "show my reminders today"],
  ["నోట్స్ తెరువు", "open notes"],
  ["notes teruvu", "open notes"],
  ["లక్ష్యాలు తెరువు", "open goals"],
  ["goals teruvu", "open goals"],
  ["మళ్లీ చెప్పు", "repeat that"],
  ["malli cheppu", "repeat that"],
  ["రద్దు చేయి", "cancel action"],
  ["cancel cheyyi", "cancel action"],
  ["చర్యను నిర్ధారించు", "confirm action"],
  ["action confirm cheyyi", "confirm action"],
  ["నంబర్లు చూపించు", "show numbers"],
  ["numbers chupinchu", "show numbers"],
  ["నంబర్లు దాచు", "hide numbers"],
  ["venakki vellu", "go back"],
  ["munduku vellu", "go forward"],
  ["form chaduvu", "read the form"],
  ["form save cheyyi", "save this"],
  ["pending tasks matrame chupinchu", "show my pending tasks"],
  ["మాట్లాడటం ఆపు", "stop speaking"],
  ["matladatam aapu", "stop speaking"],
  ["కొత్త పని సృష్టించు", "create a task"],
  ["oka task create cheyyi", "create a task"],
] as const;

const aliases = new Map<string, Translation>();
for (const [rows, language] of [
  [hindi, "hi-IN"],
  [telugu, "te-IN"],
] as const) {
  for (const [key, text] of rows) aliases.set(key, { text, language });
}

export function translateCommand(
  input: string,
  fromSpeech = false,
): Translation | undefined {
  const text = input
    .trim()
    .replace(/[.!?।]+$/u, "")
    .replace(/\s+please$/iu, "");
  const alias = aliases.get(text.toLowerCase());
  if (alias) return alias;
  const mixedNavigation =
    /^(?:(?:mera|mere|na) )?(tasks|goals|notes|reminders|documents|conversations) (?:open (karo|cheyyi)|kholo|khol do)$/iu.exec(
      text,
    );
  if (mixedNavigation)
    return {
      text: "open " + mixedNavigation[1].toLowerCase(),
      language:
        mixedNavigation[2]?.toLowerCase() === "cheyyi" ? "te-IN" : "hi-IN",
    };
  const mixedNumber =
    /^(?:number )?(\d+|[a-z]+) (?:number )?(?:select|choose) (karo|cheyyi)$/iu.exec(
      text,
    );
  if (mixedNumber)
    return {
      text: "choose number " + mixedNumber[1].toLowerCase(),
      language: mixedNumber[2].toLowerCase() === "cheyyi" ? "te-IN" : "hi-IN",
    };
  const completeTask =
    /^(\d+|first|second|third|fourth|fifth) task complete (karo|cheyyi)$/iu.exec(
      text,
    );
  if (completeTask)
    return {
      text: "complete " + completeTask[1].toLowerCase() + " task",
      language: completeTask[2].toLowerCase() === "cheyyi" ? "te-IN" : "hi-IN",
    };
  const hindiTasks =
    /^(?:(aaj ke|today ke)|mere) (?:open |pending |baaki )?(?:tasks|kaam) (?:dikhao|dikha do)$/iu.exec(
      text,
    );
  if (hindiTasks)
    return {
      text: hindiTasks[1] ? "show my tasks due today" : "show my pending tasks",
      language: "hi-IN",
    };
  const teluguTasks =
    /^(?:(ivala)(?: na)?|na) (?:pending |open )?tasks (?:anni )?(?:chupinchu|chupinchandi)$/iu.exec(
      text,
    );
  if (teluguTasks)
    return {
      text: teluguTasks[1]
        ? "show my tasks due today"
        : "show my pending tasks",
      language: "te-IN",
    };
  const teluguTaskQuestion =
    /^(?:(ivala|ఈరోజు) )?(?:na|naa|నా) (?:pending|open) tasks (enti|ఏంటి|entry)$/iu.exec(
      text,
    );
  if (
    teluguTaskQuestion &&
    (fromSpeech || teluguTaskQuestion[2].toLowerCase() !== "entry")
  ) {
    return {
      text: teluguTaskQuestion[1]
        ? "show my tasks due today"
        : "show my pending tasks",
      language: "te-IN",
      ...(teluguTaskQuestion[2].toLowerCase() === "entry"
        ? { correction: text.replace(/entry$/iu, "enti") }
        : {}),
    };
  }
  const hiNotes =
    /^(?:mujhe )?(?:my |mere |meri )?(.{1,120}?) (?:ke |ki )?notes (dikhao|dikha do|summari[sz]e karke batao|dekhna hai|dekhne hain)$/iu.exec(
      text,
    );
  if (hiNotes)
    return {
      text:
        (hiNotes[2].toLowerCase().startsWith("summar")
          ? "Summarize my notes about "
          : "Search my notes for ") + hiNotes[1],
      language: "hi-IN",
    };
  const teNotes =
    /^(?:na |naa )?(.{1,120}?) (?:gurinchi )?notes (?:chupinchu|chupinchandi)$/iu.exec(
      text,
    );
  if (teNotes)
    return { text: "Search my notes for " + teNotes[1], language: "te-IN" };
  const tePrepare =
    /^(?:ee week )?(.{1,120}?) preparation (?:plan|schedule) cheyyi$/iu.exec(
      text,
    );
  if (tePrepare)
    return { text: "Help me prepare for " + tePrepare[1], language: "te-IN" };
  if (/^(?:rehne do(?:,? confirm mat karo)?|confirm mat karo)$/iu.test(text))
    return { text: "Cancel action", language: "hi-IN" };
  if (/^(?:adi vaddu|confirm vaddu)$/iu.test(text))
    return { text: "Cancel action", language: "te-IN" };
  if (/^ee week na goals enti$/iu.test(text))
    return { text: "show my goals due this week", language: "te-IN" };
  if (/^phir se bolo na$/iu.test(text))
    return { text: "repeat that", language: "hi-IN" };
  if (/^malli cheppandi$/iu.test(text))
    return { text: "repeat that", language: "te-IN" };
  if (/^abhi cancel karo$/iu.test(text))
    return { text: "cancel action", language: "hi-IN" };
  if (/^ippudu cancel cheyyi$/iu.test(text))
    return { text: "cancel action", language: "te-IN" };
  const hi =
    /^((?:kal|aaj|कल|आज) (?:subah|shaam|सुबह|शाम) \S+(?:\s+(?:baje|बजे))?) (.{1,200}?) (?:ka reminder lagao|का रिमाइंडर लगाओ)$/iu.exec(
      text,
    );
  if (hi) return { text: `Remind me to ${hi[2]} ${hi[1]}`, language: "hi-IN" };
  const te =
    /^((?:repu|ivala|రేపు|ఈరోజు) (?:morning|evening|ఉదయం|సాయంత్రం) \S+(?:\s+(?:ki|కి))?) (.{1,200}?) (?:reminder pettu|reminder pettandi|రిమైండర్ పెట్టు)$/iu.exec(
      text,
    );
  if (te) return { text: `Remind me to ${te[2]} ${te[1]}`, language: "te-IN" };
  const timeOnly =
    /^((?:repu|ivala|రేపు|ఈరోజు) (?:morning|evening|ఉదయం|సాయంత్రం) \S+(?:\s+(?:ki|కి))?) (?:reminder pettu|reminder pettandi|రిమైండర్ పెట్టు)$/iu.exec(
      text,
    );
  if (timeOnly)
    return { text: "Create a reminder " + timeOnly[1], language: "te-IN" };
  const deadline = /^(\w+) task deadline (.{1,60}?) ki marchu$/iu.exec(text);
  if (deadline)
    return {
      text: "Change " + deadline[1] + " task deadline to " + deadline[2],
      language: "te-IN",
    };
  const currentNote = /^ee note ni summari[sz]e cheyyi$/iu.test(text);
  if (currentNote) return { text: "Summarize this note", language: "te-IN" };
  const allocation =
    /^(?:na )?(.{1,100}?) ki (\w+) (hours?|minutes?) allocate cheyyi$/iu.exec(
      text,
    );
  if (allocation)
    return {
      text:
        "Allocate " +
        allocation[2] +
        " " +
        allocation[3] +
        " to " +
        allocation[1],
      language: "te-IN",
    };
  const create =
    /^(.{1,200}?) (?:ka task banao|का काम बनाओ|task create cheyyi|పని సృష్టించు)$/iu.exec(
      text,
    );
  if (create)
    return {
      text: `Create a task called ${create[1]}`,
      language: /(?:cheyyi|సృష్టించు)$/iu.test(text) ? "te-IN" : "hi-IN",
    };
}

export function workspaceCount(
  language: VoiceLanguage,
  total: number,
): string | undefined {
  if (language === "hi-IN") return `${total} रिकॉर्ड मिले।`;
  if (language === "te-IN") return `${total} రికార్డులు దొరికాయి.`;
}

/** Select a reply locale for script and common mixed-language conversational cues. */
export function inferAdviceLocale(input: string): Locale | undefined {
  if (
    /\p{Script=Telugu}/u.test(input) ||
    /\b(?:naaku|naku)\b.*\b(?:undi|cheyyi|cheppu)\b/iu.test(input)
  )
    return "te-IN";
  if (
    /\p{Script=Devanagari}/u.test(input) ||
    /\b(?:mujhe|mujhko)\b.*\b(?:karni|karna|chahiye|hai)\b/iu.test(input)
  )
    return "hi-IN";
}
