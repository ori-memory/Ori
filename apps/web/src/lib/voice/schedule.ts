const weekday = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];
const words = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

export const scheduleStart =
  /(?:^|\s)(?:(?:due|by|at|on|for)\s+)?((?:today|tomorrow|kal|aaj|repu|ivala|कल|आज|రేపు|ఈరోజు|(?:next )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))(?=\s|$).*|\d{4}-\d{2}-\d{2}t.*)$/iu;

export function normalizeSchedule(input: string): string {
  return input
    .normalize("NFC")
    .replace(/[०-९]/gu, (digit) => String(digit.charCodeAt(0) - 0x0966))
    .replace(/[౦-౯]/gu, (digit) => String(digit.charCodeAt(0) - 0x0c66))
    .replace(/(^|\s)(?:kal|repu|कल|రేపు)(?=\s|$)/giu, "$1tomorrow")
    .replace(/(^|\s)(?:aaj|ivala|आज|ఈరోజు)(?=\s|$)/giu, "$1today")
    .replace(/(^|\s)(?:subah|सुबह|ఉదయం|udayam)(?=\s|$)/giu, "$1morning")
    .replace(
      /(^|\s)(?:shaam|sham|शाम|సాయంత్రం|sayankalam)(?=\s|$)/giu,
      "$1evening",
    )
    .replace(/\s+(?:baje|बजे|కి|ki)(?=\s|$)/giu, "")
    .replace(/\bsaat\b/giu, "seven")
    .trim();
}

/** Apply an explicit clock correction to the existing local calendar date. */
export function correctVoiceWhen(input: string, now: Date, reference?: string) {
  const scheduled = parseVoiceWhen(input, now);
  if (scheduled || !reference) return scheduled;
  const clock =
    /^(?:at )?(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)$/iu.exec(
      normalizeSchedule(input),
    );
  if (!clock) return undefined;
  const hours = Number(clock[1]);
  if (hours < 1 || hours > 12) return undefined;
  const date = new Date(reference);
  const localHour =
    (hours % 12) + (clock[3].toLowerCase().startsWith("p") ? 12 : 0);
  date.setHours(localHour, Number(clock[2] ?? 0), 0, 0);
  return date > now && date.getHours() === localHour
    ? date.toISOString()
    : undefined;
}

export function parseVoiceWhen(input: string, now: Date): string | undefined {
  const value = normalizeSchedule(input).toLowerCase();
  const iso =
    /^(\d{4})-(\d{2})-(\d{2})t(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:z|[+-](?:0\d|1[0-4]):[0-5]\d)$/u.exec(
      value,
    );
  if (iso) {
    const [, year, month, day] = iso;
    const check = new Date(`${year}-${month}-${day}T00:00:00Z`);
    const date = new Date(value.toUpperCase());
    return check.getUTCDate() === Number(day) && date > now
      ? date.toISOString()
      : undefined;
  }
  const relative =
    /^(today|tomorrow|(?:next )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))(?: at)? (?:(morning|afternoon|evening|night)(?: at)?\s*)?(?:(noon|midnight)|(\d{1,2}|[a-z]+)(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?)?$/u.exec(
      value,
    );
  if (!relative) return undefined;
  const [, day, period, special, hour, minute, meridiem] = relative;
  const defaults: Record<string, number> = {
    morning: 9,
    afternoon: 14,
    evening: 18,
    night: 20,
  };
  if (!period && !special && !hour) return undefined;
  let hours = special
    ? special === "noon"
      ? 12
      : 0
    : hour
      ? /^\d+$/u.test(hour)
        ? +hour
        : words.indexOf(hour)
      : defaults[period];
  if (meridiem || (period && hour)) {
    if (hours < 1 || hours > 12) return undefined;
    const pm = meridiem ? meridiem.startsWith("p") : period !== "morning";
    hours = (hours % 12) + (pm ? 12 : 0);
  }
  if (hours < 0 || hours > 23) return undefined;
  const date = new Date(now);
  if (day === "tomorrow") date.setDate(date.getDate() + 1);
  else if (day !== "today") {
    const next = day.startsWith("next ");
    const target = weekday.indexOf(day.replace(/^next /u, ""));
    const distance = (target - date.getDay() + 7) % 7;
    date.setDate(date.getDate() + (distance || 7) + (next && distance ? 7 : 0));
  }
  date.setHours(hours, Number(minute ?? 0), 0, 0);
  return date.getHours() === hours && date > now
    ? date.toISOString()
    : undefined;
}
