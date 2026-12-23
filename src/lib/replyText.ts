/** What a reply says in the sender's own words, and whether it asks us to stop emailing. */

const QUOTE_STARTS: ((line: string, lines: string[], index: number) => boolean)[] = [
  (line) => /^on .+wrote:$/i.test(line),
  (line, lines, index) => /^on .+/i.test(line) && /wrote:$/i.test(lines[index + 1]?.trim() ?? ""),
  (line) => /^-{2,}\s*(original|forwarded) message/i.test(line),
  (line) => /^(_{10,}|begin forwarded message:|--|sent from my .*)$/i.test(line),
  (line, lines, index) => /^from:/i.test(line) && lines.slice(index + 1, index + 4).some((next) => /^(sent|date):/i.test(next.trim())),
];

const NOT_THEIR_WORDS = [/^>/, /^\[image:[^\]]*\]$/i, /^this is a sales email from defect/i, /reply ["“]?no thanks["”]?.{0,80}(won.t|will not) email/i];

export function newTextOf(body: string): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const cut = lines.findIndex((line, index) => QUOTE_STARTS.some((starts) => starts(line.trim(), lines, index)));
  return (cut === -1 ? lines : lines.slice(0, cut))
    .filter((line) => !NOT_THEIR_WORDS.some((pattern) => pattern.test(line.trim())))
    .join("\n")
    .trim();
}

const LIST = "((your|this|the) (mailing |email )?(list|emails?)|the monthly reports?)";

const REQUEST = new RegExp(
  `^(${[
    "stop",
    `unsubscribe( me)?( from ${LIST})?`,
    `remove (me|us)( from ${LIST})?`,
    `take (me|us) off( ${LIST})?`,
    "stop (emailing|contacting|sending)( (me|us))?( emails)?( again)?",
    "(do not|don't|dont) (email|contact) (me|us)( again)?",
    "opt (me |us )?out",
    "no thanks?( you)?",
    "not interested",
  ].join("|")})$`,
);

const MENTION = /\b(unsubscribe|remove (me|us)\b|take (me|us) off|stop (emailing|contacting|sending)|(do not|don't|dont) (email|contact) (me|us)|opt (me |us )?out|no thanks?\b|not interested)|^\s*stop\b/m;

const FILLER = /^(please|pls|but|thanks|thank you)\b\s*|\s*\b(please|pls|but|thanks|thank you)$/;
const PLEASANTRY = /^((hi|hello|hey|dear)( \S+){0,2}|((best|kind|warm) )?(regards|best|cheers|sincerely))$/;
/** Where their words are read for a mention: far enough for a reply, short of a long footer. */
const MENTION_WINDOW = 600;

const normalized = (text: string) => text.toLowerCase().replaceAll("’", "'").replace(/[^\S\n]+/g, " ").replace(/\bno, thank/g, "no thank");

const isRequest = (sentence: string) => REQUEST.test(sentence);

/** Longer than any removal request with its politeness, so there is nothing to strip it down to. */
const LONGEST_REQUEST = 200;

/** Stops at the request itself, so "but no thanks" keeps the "thanks" that belongs to it. */
function withoutFiller(sentence: string): string {
  let rest = sentence;
  while (rest.length <= LONGEST_REQUEST && !isRequest(rest) && FILLER.test(rest)) rest = rest.replace(FILLER, "").trim();
  return rest;
}

/** One or two capitalized words alone on the last line: the name they signed with. */
function withoutSignedName(text: string): string {
  const lines = text.split("\n");
  const last = lines.at(-1)?.trim() ?? "";
  const isName = lines.length > 1 && /^\p{Lu}[\p{L}'-]*( \p{Lu}[\p{L}'-]*)?$/u.test(last) && !isRequest(normalized(last));
  return isName ? lines.slice(0, -1).join("\n") : text;
}

/** Each thing they said that is not a greeting, a sign-off or politeness. A request is kept whole. */
function sentencesOf(text: string): string[] {
  return normalized(withoutSignedName(text))
    .split(/[.!?\n;,]+|\band\b/)
    .map((sentence) => sentence.trim())
    .map(withoutFiller)
    .filter((sentence) => sentence && !PLEASANTRY.test(sentence));
}

const mentionsRemoval = (text: string) => MENTION.test(normalized(text).slice(0, MENTION_WINDOW));

export type OptOutReading = "opt_out" | "doubt" | "none";

/** "opt_out" only when the whole reply is a removal request; a mention inside anything else is a "doubt" for a founder. */
export function optOutReading(body: string): OptOutReading {
  const text = newTextOf(body);
  const sentences = sentencesOf(text);
  if (sentences.length > 0 && sentences.every(isRequest)) return "opt_out";
  return mentionsRemoval(text) ? "doubt" : "none";
}
