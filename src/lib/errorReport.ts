/** What an error report may hold. Pure, and used in the browser and on the server, so the tests can read every rule. */
import { isMeasuredPath } from "./measuredVisit";

/** Where the browser sends an error. The answer is always empty. */
export const ERROR_REPORTS_PATH = "/api/errors";

/** The commit this copy of the site was built from, or "" outside a deploy. */
export const DEPLOYED_COMMIT = process.env.NEXT_PUBLIC_DEPLOYED_COMMIT ?? "";

export type ErrorReport = { name: string; message: string; stack: string; route: string };

const MESSAGE_LIMIT = 300;
const FRAME_LIMIT = 200;
const MOST_FRAMES = 12;

/** A failed query lists the values it was given after this word, and those are what people typed. */
const QUERY_VALUES = /\bparams:[\s\S]*/i;
/**
 * "reading 'name'" names a property in our code, and "told_at" a column. Any other quoted text can be what somebody
 * typed. An apostrophe inside a word opens no quote.
 */
const QUOTED = /(\((?:reading|setting) '[\w$]{1,40}'\)|"[a-z]+(?:_[a-z]+)+")|"[^"]*"|(?<!\w)'[^']*'|`[^`]*`|“[^”]*”/g;
const EMAIL = /[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}/gi;
const LONG_NUMBER = /(?:\+|\()?\d[\d\s().-]{5,}\d/g;
const LONG_ID = /\b(?=[\w-]*\d)[\w-]{16,}\b/g;

/** These addresses carry a business's private code, and a query can carry a sign-in token. */
const PRIVATE_CODE = /\/(welcome|p|review)\/[^/?#"'\s]+/g;
const QUERY = /\?[\w.~-]+=[^#"'\s]*/g;

/** The error's own words without what a person typed, an address, a number or a code. */
export function cleanMessage(text: string): string {
  return text
    .replace(QUERY_VALUES, "params: [left out]")
    .replace(PRIVATE_CODE, "/$1/[code]")
    .replace(QUERY, "")
    .replace(QUOTED, (_match, property?: string) => property ?? "[left out]")
    .replace(EMAIL, "[email]")
    .replace(LONG_ID, "[id]")
    .replace(LONG_NUMBER, "[number]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MESSAGE_LIMIT);
}

const PLACE = /((?:https?:\/\/|file:\/\/|webpack|\/|node:)[^\s()@]+:\d+:\d+)\)?\s*$/;
/** "at save (", "at async new Form (" in Chrome, and "save@" in Safari and Firefox. */
const CALLER = /^\s*(?:at\s+)?(?:async\s+)?((?:new\s+)?[\w$.<>]{1,80})(?:\s+\[as [\w$]{1,40}\])?\s*[@(]$/;
const NO_CALLER = /^\s*(?:at\s+)?(?:async\s+)?@?$/;
const HOST = /^(?:https?|file):\/\/[^/]*/;

function cleanFrame(line: string): string | null {
  const place = PLACE.exec(line);
  if (!place) return null;
  const before = line.slice(0, place.index);
  const caller = CALLER.exec(before)?.[1] ?? (NO_CALLER.test(before) ? "anonymous" : null);
  return caller && `at ${caller} (${place[1].replace(HOST, "").replace(/\?[^:]*/, "")})`.slice(0, FRAME_LIMIT);
}

/** Only lines that are a place in the code are kept, so a stack can't carry words somebody wrote. */
export function cleanStack(stack: string): string {
  return stack
    .split("\n")
    .map(cleanFrame)
    .filter((frame) => frame !== null)
    .slice(0, MOST_FRAMES)
    .join("\n");
}

/** Every segment after one of these is a site's name or a private code. */
const NAMED_PAGES = /^\/(welcome|p|review|portal\/edit|portal\/billing)\/[^/]+/;

/** The page without the business it was for. */
export const cleanRoute = (path: string) => path.split(/[?#]/)[0].replace(NAMED_PAGES, "/$1/[code]").replace(LONG_ID, "[id]").slice(0, MESSAGE_LIMIT);

/** Next and React travel through these, and a page that a browser left half loaded throws the rest. None is a fault in our code. */
const NOT_A_FAULT = [
  /^NEXT_|NEXT_REDIRECT|NEXT_HTTP_ERROR/,
  /Failed to find Server Action/i,
  /ChunkLoadError|Loading chunk|dynamically imported module|Importing a module script failed/i,
  /^Script error\.?$/i,
  /ResizeObserver loop/i,
  /AbortError|The (?:user|operation was) aborted|^aborted$|ECONNRESET/i,
  /^(?:TypeError: )?(?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?|network error)$/i,
  /This welcome link can't start a checkout/,
];

const EXTENSION = /(?:chrome|moz|safari-web)-extension:\/\//;

type Thrown = { name?: unknown; message?: unknown; stack?: unknown; digest?: unknown; cause?: unknown };

const words = (value: unknown) => (typeof value === "string" ? value : "");
const thrownParts = (error: unknown): Thrown => (typeof error === "object" && error !== null ? error : { message: String(error) });

/** A database error says what went wrong in its cause, under a message that only repeats the query. */
function fullMessage(error: Thrown): string {
  const cause = error.cause ? words(thrownParts(error.cause).message) : "";
  return cause ? `${words(error.message).slice(0, MESSAGE_LIMIT / 2)} Cause: ${cause}` : words(error.message);
}

const isFault = (error: Thrown) => {
  const said = [words(error.name), words(error.message), words(error.digest)];
  return !EXTENSION.test(words(error.stack)) && !NOT_A_FAULT.some((pattern) => said.some((text) => pattern.test(text)));
};

/** Admin and designer pages are ours, and machines call the other API routes. */
export const isCustomerPath = (path: string) => isMeasuredPath(path) && !/^\/api\/(?:cron|engine|runner|bot|admin|dev|errors)(?:\/|$)/.test(path);

/** The report to keep for an error on this page, or null when it isn't a customer's or isn't a fault. */
export function reportOf(error: unknown, path: string): ErrorReport | null {
  const thrown = thrownParts(error);
  if (!isCustomerPath(path) || !isFault(thrown)) return null;
  return {
    name: cleanMessage(words(thrown.name) || "Error").slice(0, 60),
    message: cleanMessage(fullMessage(thrown)),
    stack: cleanStack(words(thrown.stack)),
    route: cleanRoute(path),
  };
}
