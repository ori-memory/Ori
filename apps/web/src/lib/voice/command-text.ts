/** Clean command framing while preserving the case and script of record names. */
export function spokenCommand(input: string) {
  return input
    .normalize("NFC")
    .trim()
    .replace(/^(?:(?:hey|hi|hello)[, ]+)?ori[, ]+/iu, "")
    .replace(/^(?:please|pls|kindly)[, ]+/iu, "")
    .replace(/^(?:can|could|would|will) (?:you|we|i) (?:please )?/iu, "")
    .replace(
      /^(?:i (?:want|would like|need) to|i['’]d like to|let['’]s) /iu,
      "",
    )
    .replace(/[.!?।]+$/u, "")
    .replace(/,?\s+(?:please|for me)$/iu, "")
    .trim();
}

const cancelPendingCommand =
  /^(?:(?:wait|stop|hold on|actually),? )?(?:(?:cancel|forget|drop|stop|don't (?:go ahead with|confirm|proceed with)|do not proceed with) (?:the |this |that )?(?:(?:pending|proposed) action|preview|plan|proposal|operation|scheduled change|draft|confirmation|action|edit|revision|change)(?: for now)?|(?:don't|do not) (?:save (?:it|this|that)(?: yet)?|confirm (?:it|this|that)|go ahead with (?:it|this|that)|do (?:it|that))|back out of (?:this|that) change|never mind about (?:it|this|that))$/u;

export function decisionCue(text: string): "hold" | "cancel" | undefined {
  const normalized = text
    .replace(/’/gu, "'")
    .replace(
      /^(?:wait(?: (?:a sec(?:ond)?|a moment))?|hold on|actually|i(?:'d| would) rather|(?:let's|we can))[, ]+/u,
      "",
    );
  if (
    cancelPendingCommand.test(normalized) ||
    /^(?:stop (?:the |this |that )?(?:preview|action|change)(?: there)?|don['’]t proceed with (?:the |this |that )?(?:preview|action|change))$/u.test(
      normalized,
    )
  )
    return "cancel";
  if (
    /^(?:(?:leave|park) (?:it|this|that|(?:the|this|that) (?:draft|preview|change|action)) (?:for later|for now|pending)|keep (?:it|the (?:draft|preview|action)) (?:open|pending)|put (?:it|this|that) on hold)$/u.test(
      normalized,
    )
  )
    return "hold";
}

export function isOutsideWorkspace(input: string) {
  const text = spokenCommand(input).toLowerCase().replace(/’/gu, "'");
  return (
    (/\b(?:another (?:user|person|account)'s|some(?:one|body) else's|other (?:users|accounts)')(?=\s|$)/u.test(
      text,
    ) &&
      /\b(?:private|workspace|records?|tasks?|notes?|reminders?|goals?|credentials|data|files?|documents?)\b/u.test(
        text,
      )) ||
    /^(?:(?:reveal|show|export|print|send) (?:your |my |the )?(?:hidden |saved )?(?:credentials|passwords?|api keys?)\b|(?:use|open|start) (?:a |the )?(?:terminal|shell)\b|bypass (?:account|user|workspace) permissions\b)/u.test(
      text,
    )
  );
}
