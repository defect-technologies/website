import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { slotsUsed, takeSlots, type Cap } from "../attempts";
import { db } from "../db/client";
import { portalAccounts, portalLinks } from "../db/schema";
import { emailReady, sendPlainEmail } from "../editor/linkSender";
import { env } from "../env";
import { tellFoundersOncePerDay } from "../flags/founderNotice";
import { hashPassword, passwordMatches, PASSWORD_MIN } from "./passwords";
import { hasPortalAccess } from "../sites/clientSites";
import { startPortalSession } from "./session";

const LINK_MINUTES = 15;
const FAILURES_PER_CALLER = 5;
const FAILURES_PER_SITE = 20;
const LOCKOUT_MINUTES = 15;
const DAY_MINUTES = 24 * 60;
/** The email plan sends 100 a day. Public requests stop short of that, so the links founders send still go. */
const LINK_BUDGET: Cap = { bucket: "link-budget", limit: 70, minutes: DAY_MINUTES };
const LINK_BUDGET_WARNING = 50;

const hash = (code: string) => createHash("sha256").update(code).digest("hex");
const normalize = (email: string) => email.trim().toLowerCase();
const bucket = (...parts: string[]) => parts.join("|");

/** Only portal pages may follow a sign-in, so a link can't be used to send someone elsewhere. */
export function safeNext(next: string | null | undefined): string {
  return next && /^\/portal(\/[\w\-/]*)?$/.test(next) ? next : "/portal";
}

async function signIn(email: string) {
  await (await db())
    .insert(portalAccounts)
    .values({ email, lastSignInAt: new Date() })
    .onConflictDoUpdate({ target: portalAccounts.email, set: { lastSignInAt: new Date() } });
  await startPortalSession(email);
}

export type PasswordSignIn = "signed-in" | "wrong" | "locked";

function passwordCaps(email: string, callerKey: string | undefined): Cap[] {
  const perCaller = callerKey ? [{ bucket: bucket("wrong-password", callerKey, email), limit: FAILURES_PER_CALLER, minutes: LOCKOUT_MINUTES }] : [];
  return [...perCaller, { bucket: email, limit: FAILURES_PER_SITE, minutes: LOCKOUT_MINUTES }];
}

/** The same answer for an unknown email and a wrong password, so the form can't reveal who our clients are. */
export async function signInWithPassword(rawEmail: string, password: string, callerKey?: string): Promise<PasswordSignIn> {
  const email = normalize(rawEmail);
  const attempt = await takeSlots(passwordCaps(email, callerKey));
  if (!attempt.ok) return "locked";
  const [account] = await (await db()).select().from(portalAccounts).where(eq(portalAccounts.email, email));
  const matches = Boolean(account?.passwordHash) && (await passwordMatches(password, account.passwordHash));
  if (!matches || !(await hasPortalAccess(email))) return "wrong";
  await attempt.release();
  await signIn(email);
  return "signed-in";
}

function linkEmailText(url: string): string {
  return [
    "Hi,",
    "",
    `Here's your link to sign in to your Defect Technologies portal. It works once, within the next ${LINK_MINUTES} minutes:`,
    url,
    "",
    "If you didn't ask for this, you can ignore this email and nothing will change.",
    "",
    "Warmly,",
    "The Defect Technologies team",
    "hello@defect.tech",
  ].join("\n");
}

export type LinkRequest = "sent" | "not-ready" | "limited";

function callerCaps(email: string, callerKey: string | undefined): Cap[] {
  if (!callerKey) return [];
  return [
    { bucket: bucket("link-request", callerKey, email), limit: 3, minutes: LINK_MINUTES },
    { bucket: bucket("link-caller", callerKey), limit: 10, minutes: DAY_MINUTES },
  ];
}

function recipientCaps(email: string): Cap[] {
  return [
    { bucket: bucket("link-quarter", email), limit: 10, minutes: LINK_MINUTES },
    { bucket: bucket("link-day", email), limit: 15, minutes: DAY_MINUTES },
  ];
}

async function sendLink(email: string, next: string) {
  const code = randomBytes(32).toString("base64url");
  await (await db()).insert(portalLinks).values({ codeHash: hash(code), email, next: safeNext(next), expiresAt: new Date(Date.now() + LINK_MINUTES * 60 * 1000) });
  const url = new URL("/portal/open", env.siteUrl());
  url.searchParams.set("code", code);
  try {
    await sendPlainEmail({ to: email, subject: "Your link to sign in to Defect Technologies", text: linkEmailText(url.toString()) });
  } catch (error) {
    console.error("[portal] Sign-in email failed to send", error);
    await tellFoundersOncePerDay("link-send-failed", "A sign-in email did not send", `The email service refused a sign-in link for ${email}: ${(error as Error).message}`);
  }
}

async function warnAboutLinkBudget() {
  const used = await slotsUsed(LINK_BUDGET);
  if (used >= LINK_BUDGET.limit) {
    await tellFoundersOncePerDay("link-budget-spent", "Sign-in emails are used up for today", `${used} sign-in links went out in the last day. The sign-in pages send no more until some of them are a day old.`);
  } else if (used >= LINK_BUDGET_WARNING) {
    await tellFoundersOncePerDay("link-budget-low", "Sign-in emails are running low", `${used} of ${LINK_BUDGET.limit} sign-in links went out in the last day.`);
  }
}

/**
 * Emails a one-time sign-in link to an owner or editor. Answers "sent" for an email with no site, so nobody learns
 * who has a site. A request over a cap answers "limited", and each caller has its own cap so one cannot use up another's.
 * The daily budget is checked before the email is, so a spent budget says nothing about who has a site.
 */
export async function emailPortalLink(rawEmail: string, next: string, callerKey?: string): Promise<LinkRequest> {
  if (!emailReady()) return "not-ready";
  if ((await slotsUsed(LINK_BUDGET)) >= LINK_BUDGET.limit) return "limited";
  const email = normalize(rawEmail);
  if (!(await takeSlots(callerCaps(email, callerKey))).ok) return "limited";
  if (!(await hasPortalAccess(email))) return "sent";
  if (!(await takeSlots([...recipientCaps(email), LINK_BUDGET])).ok) return "limited";
  await sendLink(email, next);
  await warnAboutLinkBudget();
  return "sent";
}

/** Looks without spending, so mail scanners that open links on arrival don't use them up. */
export async function portalLinkIsGood(code: string): Promise<boolean> {
  if (!code) return false;
  const [link] = await (await db())
    .select({ email: portalLinks.email })
    .from(portalLinks)
    .where(and(eq(portalLinks.codeHash, hash(code)), isNull(portalLinks.usedAt), gt(portalLinks.expiresAt, new Date())));
  return Boolean(link);
}

/** Spends the link and signs its owner in. Returns where to go next, or null if the link is no good. */
export async function signInWithLink(code: string): Promise<string | null> {
  if (!code) return null;
  const [link] = await (await db())
    .update(portalLinks)
    .set({ usedAt: new Date() })
    .where(and(eq(portalLinks.codeHash, hash(code)), isNull(portalLinks.usedAt), gt(portalLinks.expiresAt, new Date())))
    .returning({ email: portalLinks.email, next: portalLinks.next });
  if (!link || !(await hasPortalAccess(link.email))) return null;
  await signIn(link.email);
  return safeNext(link.next);
}

/** Signs in someone Google has vouched for, if they own or edit a site. */
export async function signInWithGoogle(email: string): Promise<boolean> {
  if (!(await hasPortalAccess(normalize(email)))) return false;
  await signIn(normalize(email));
  return true;
}

export async function hasPassword(email: string): Promise<boolean> {
  const [account] = await (await db()).select({ passwordHash: portalAccounts.passwordHash }).from(portalAccounts).where(eq(portalAccounts.email, email));
  return Boolean(account?.passwordHash);
}

export type PasswordChange = "saved" | "too-short" | "wrong-current";

/** An owner already signed in sets a password; changing one needs the current one. */
export async function setPassword(email: string, current: string, next: string): Promise<PasswordChange> {
  if (next.length < PASSWORD_MIN) return "too-short";
  const [account] = await (await db()).select().from(portalAccounts).where(eq(portalAccounts.email, email));
  if (account?.passwordHash && !(await passwordMatches(current, account.passwordHash))) return "wrong-current";
  const saved = { passwordHash: await hashPassword(next), passwordSetAt: new Date() };
  await (await db())
    .insert(portalAccounts)
    .values({ email, ...saved })
    .onConflictDoUpdate({ target: portalAccounts.email, set: saved });
  return "saved";
}
