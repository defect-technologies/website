import "server-only";

export type Part = {
  mimeType?: string;
  filename?: string;
  body?: { data?: string; attachmentId?: string };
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

function htmlToText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<\/td>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, entity)
    .replace(/\n\s*\n(\s*\n)+/g, "\n\n")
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
