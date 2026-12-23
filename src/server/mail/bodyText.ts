import "server-only";

export type Part = {
  mimeType?: string;
  filename?: string;
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: Part[];
  headers?: { name: string; value: string }[];
};

const decode = (data?: string) => (data ? Buffer.from(data, "base64url").toString("utf8") : "");

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function entity(match: string, name: string): string {
  if (!name.startsWith("#")) return NAMED_ENTITIES[name.toLowerCase()] ?? match;
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : match;
}

/** Far more than a written message needs. */
const LONGEST_HTML = 1_000_000;

/**
 * Removes each stretch from an opening mark to the first closing mark after it. A mark that never closes is searched
 * for only once, so broken HTML takes no longer to read than good HTML.
 */
function withoutSections(html: string, opening: RegExp, closingOf: (name: string) => RegExp): string {
  const unclosed = new Set<string>();
  let kept = "";
  let from = 0;
  for (const { 0: mark, 1: name = "", index } of html.matchAll(opening)) {
    if (index < from || unclosed.has(name.toLowerCase())) continue;
    const closing = closingOf(name);
    closing.lastIndex = index + mark.length;
    if (!closing.test(html)) {
      unclosed.add(name.toLowerCase());
      continue;
    }
    kept += html.slice(from, index);
    from = closing.lastIndex;
  }
  return kept + html.slice(from);
}

function withoutHiddenParts(html: string): string {
  const uncommented = withoutSections(html, /<!--/g, () => /-->/g);
  return withoutSections(uncommented, /<(style|script|head)\b/gi, (name) => new RegExp(`</${name}>`, "gi"));
}

/** Three or more line breaks, with only space between them, become one empty line. */
function oneEmptyLineAtMost(run: string): string {
  return run.split("\n").length > 3 ? `\n\n${run.slice(run.lastIndexOf("\n") + 1)}` : run;
}

function htmlToText(html: string): string {
  return withoutHiddenParts(html.slice(0, LONGEST_HTML))
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<\/td>/gi, " ")
    .replace(/<[^<>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, entity)
    .replace(/\n\s*/g, oneEmptyLineAtMost)
    .trim();
}

const isAttached = (part: Part) => Boolean(part.filename) || part.mimeType === "message/rfc822";

const imageMarker = (part: Part) => (part.filename && part.mimeType?.startsWith("image/") ? `[image: ${part.filename}]` : "");

const hasPlainText = (part: Part): boolean => (part.mimeType === "text/plain" && !isAttached(part) && Boolean(part.body?.data)) || (part.parts ?? []).some(hasPlainText);

/** Of the alternatives, the one with plain text, else the HTML one. */
function preferred(alternatives: Part[]): Part[] {
  const chosen = alternatives.find(hasPlainText) ?? alternatives.find((part) => part.mimeType !== "text/plain");
  return chosen ? [chosen] : [];
}

const LEAF_TEXT: Record<string, (data: string) => string> = { "text/plain": (data) => data, "text/html": htmlToText };

function pieces(part: Part): string[] {
  if (isAttached(part)) return [imageMarker(part)];
  if (part.mimeType === "multipart/alternative") return preferred(part.parts ?? []).flatMap(pieces);
  if (part.parts) return part.parts.flatMap(pieces);
  return [LEAF_TEXT[part.mimeType ?? ""]?.(decode(part.body?.data)).trim() ?? ""];
}

/** Every inline text of a message in order, with a marker for each pasted or attached picture that text follows. */
export function bodyText(payload: Part): string {
  const found = pieces(payload).filter(Boolean);
  const lastText = found.findLastIndex((piece) => !/^\[image: [^\]]*\]$/.test(piece));
  return found.slice(0, lastText + 1).join("\n\n").replaceAll("\u0000", "");
}
