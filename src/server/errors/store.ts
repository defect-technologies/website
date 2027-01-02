import "server-only";
import { createHash } from "node:crypto";
import { and, eq, lt, notExists, sql } from "drizzle-orm";
import type { ErrorReport } from "@/lib/errorReport";
import { takeSlots, type Cap } from "../attempts";
import { raiseFlag } from "../bots/flags";
import { db } from "../db/client";
import { customerErrorPeople, customerErrors, flags, type CustomerError, type Flag } from "../db/schema";
import { env } from "../env";
import { handFlagToClaude } from "../flags/claudeQueue";

/** Who handed Claude the card when no founder did. It reads as a name in the activity log and the queue. */
export const AUTOMATIC = "automatic@defect.tech";

/** Each fix is a Claude session of up to 40 minutes on the laptop that also builds sites. Past this, a founder decides. */
const FIXES_PER_DAY: Cap = { bucket: "error-fix-day", limit: 5, minutes: 24 * 60 };

const KEPT_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export type Source = CustomerError["source"];
/** `email` is the signed-in client it happened to, or "" for anyone else. */
export type Occurrence = { report: ErrorReport; source: Source; email: string };

/** Line numbers and file names change with every build, so the same fault is told by its words and its page. */
const fingerprintOf = ({ report, source }: Occurrence) => createHash("sha256").update([source, report.name, report.message, report.route].join("\n")).digest("hex");

async function count(occurrence: Occurrence): Promise<CustomerError> {
  const { report, source } = occurrence;
  const now = new Date();
  const [row] = await (await db())
    .insert(customerErrors)
    .values({ ...report, source, fingerprint: fingerprintOf(occurrence) })
    .onConflictDoUpdate({ target: customerErrors.fingerprint, set: { times: sql`${customerErrors.times} + 1`, lastAt: now, stack: report.stack } })
    .returning();
  return row;
}

/** Someone who was told about a fix and meets the error again is told about the next fix too. */
async function rememberPerson(errorId: string, email: string) {
  const now = new Date();
  await (await db())
    .insert(customerErrorPeople)
    .values({ errorId, email })
    .onConflictDoUpdate({ target: [customerErrorPeople.errorId, customerErrorPeople.email], set: { lastAt: now, toldAt: null } });
}

const AREAS: [RegExp, string][] = [
  [/^\/portal/, "the client portal"],
  [/^\/welcome/, "the checkout page"],
  [/^\/start/, "the sign-up form"],
  [/^\/call/, "the call booking page"],
  [/^\/edit/, "the editor sign-in page"],
];

const areaOf = (route: string) => AREAS.find(([pattern]) => pattern.test(route))?.[1] ?? "defect.tech";

/** What Claude and the founders read. It never says who it happened to. */
function detailsOf(error: CustomerError): string {
  return [`Where it was caught: ${error.source}`, `Page: ${error.route}`, `Error: ${error.name}: ${error.message}`, error.stack].filter(Boolean).join("\n");
}

async function openCard(error: CustomerError, urgent: boolean): Promise<Flag> {
  const { flag } = await raiseFlag("overseer", null, {
    headline: `Something broke on ${areaOf(error.route)} (${error.fingerprint.slice(0, 6)})`,
    needs: "fix",
    ask: "Find what broke and fix it.",
    options: [],
    fixer: "claude",
    topic: "customer-error",
    urgent,
    details: detailsOf(error),
    link: env.siteUrl(),
  });
  await (await db()).update(customerErrors).set({ flagId: flag.id, fixedAt: null, fixCommit: "" }).where(eq(customerErrors.id, error.id));
  return flag;
}

/**
 * Claude starts by itself on an error our own server threw or one a signed-in client's browser sent. Anyone on the
 * internet can send the other browser reports, so a founder hands those over.
 */
const startsByItself = ({ source, email }: Occurrence) => source === "server" || Boolean(email);

const takeFix = async () => (await takeSlots([FIXES_PER_DAY])).ok;

async function flagOf(error: CustomerError): Promise<Flag | null> {
  if (!error.flagId) return null;
  const [flag] = await (await db()).select().from(flags).where(eq(flags.id, error.flagId));
  return flag ?? null;
}

/** Nobody has handed this card over, and Claude hasn't handed it back. */
const isUntouched = (flag: Flag) => flag.status === "open" && flag.fixer === "claude" && flag.reviewer === "";

/** A dismissed card stays dismissed. An error that was fixed and happens again gets a new one. */
const needsCard = (flag: Flag | null) => !flag || flag.status === "fixed";

async function raise(error: CustomerError, occurrence: Occurrence) {
  // Requests that meet a new error at the same moment open one card.
  if (!(await takeSlots([{ bucket: `error-card|${error.id}`, limit: 1, minutes: 1 }])).ok) return;
  const automatic = startsByItself(occurrence) && (await takeFix());
  const card = await openCard(error, !automatic);
  if (automatic) await handFlagToClaude(card.id, AUTOMATIC);
}

export async function keepError(occurrence: Occurrence): Promise<void> {
  const error = await count(occurrence);
  if (occurrence.email) await rememberPerson(error.id, occurrence.email);
  const flag = await flagOf(error);
  if (needsCard(flag)) return raise(error, occurrence);
  if (flag && isUntouched(flag) && startsByItself(occurrence) && (await takeFix())) await handFlagToClaude(flag.id, AUTOMATIC);
}

/** The review queue keeps its cards, so the error's page and text are taken off a card once its error is gone. */
async function clearOldCards(before: Date) {
  const database = await db();
  const stillKept = database.select({ id: customerErrors.id }).from(customerErrors).where(eq(customerErrors.flagId, flags.id));
  await database
    .update(flags)
    .set({ details: "" })
    .where(and(eq(flags.topic, "customer-error"), lt(flags.at, before), notExists(stillKept)));
}

/** The daily job deletes what hasn't happened for 90 days, with the people it happened to. */
export async function deleteOldErrors(now: Date): Promise<number> {
  const before = new Date(now.getTime() - KEPT_DAYS * DAY_MS);
  const old = await (await db()).delete(customerErrors).where(lt(customerErrors.lastAt, before)).returning({ id: customerErrors.id });
  await clearOldCards(before);
  return old.length;
}
