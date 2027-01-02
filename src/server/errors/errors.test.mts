/** A customer's error from the first report to the email that says it's fixed. */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { eq } from "drizzle-orm";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
const sent: { to: string; subject: string; text: string }[] = [];
const founders: string[] = [];
let refuse = false;
mock.module("../editor/linkSender", {
  namedExports: {
    emailReady: () => true,
    sendPlainEmail: async (email: (typeof sent)[number]) => {
      if (refuse) throw new Error("refused");
      sent.push(email);
    },
  },
});
mock.module("../flags/notify", { namedExports: { alertFounders: async () => founders.push("alert"), emailFounders: async (subject: string) => founders.push(subject) } });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.SITE_URL = "https://defect.tech";

const close = await startEmptyTestDatabase();
after(close);

const { db } = await import("../db/client");
const { clientSites, customerErrorPeople, customerErrors, flags, portalFailedSignIns } = await import("../db/schema");
const { keepError, deleteOldErrors } = await import("./store");
const { keepHandledError } = await import("./serverErrors");
const { errorFixed, tellAboutError } = await import("./fixed");
const { claimClaudeFlag, reportClaudeFlag, waitingClaudeFlags } = await import("../flags/claudeQueue");

const database = await db();
const COMMIT = "a".repeat(40);
const CLIENT = "maria@tacos.example";
const report = (message = "x is not a function") => ({ name: "TypeError", message, stack: "at save (/a.js:1:1)", route: "/portal" });
const forgetCaps = () => database.delete(portalFailedSignIns);
const onlyError = async () => (await database.select().from(customerErrors))[0];

async function fix() {
  const [waiting] = await waitingClaudeFlags();
  assert.ok(await claimClaudeFlag(waiting.id));
  const flag = await reportClaudeFlag(waiting.id, "fixed", "The save button works again.");
  await errorFixed(flag!, COMMIT);
}

beforeEach(async () => {
  for (const table of [customerErrorPeople, customerErrors, flags, clientSites, portalFailedSignIns]) await database.delete(table);
  await database.insert(clientSites).values({ slug: "marias-tacos", ownerEmail: CLIENT, url: "https://tacos.example", createdBy: "test" });
  sent.length = founders.length = 0;
  refuse = false;
});

test("one fault is one card for Claude, however often it happens, and the card names nobody", async () => {
  await keepError({ report: report(), source: "server", email: CLIENT });
  await keepError({ report: report(), source: "server", email: "" });
  const waiting = await waitingClaudeFlags();
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].topic, "customer-error");
  assert.doesNotMatch(JSON.stringify(waiting), /maria/i);
  assert.equal((await onlyError()).times, 2);
});

test("a report from a browser nobody signed in on waits for a founder, until a client meets it too", async () => {
  await keepError({ report: report(), source: "browser", email: "" });
  assert.equal((await waitingClaudeFlags()).length, 0);
  assert.deepEqual(founders, ["alert"]);
  await keepError({ report: report(), source: "browser", email: CLIENT });
  assert.equal((await waitingClaudeFlags()).length, 1);
});

test("past five fixes a day, the founders decide", async () => {
  for (let index = 0; index < 6; index += 1) await keepError({ report: report(`fault ${"abcdef"[index]}`), source: "server", email: "" });
  assert.equal((await waitingClaudeFlags()).length, 5);
  assert.deepEqual(founders, ["alert"]);
});

test("once the fix is live, the client it happened to is told once", async () => {
  await keepError({ report: report(), source: "server", email: CLIENT });
  await keepError({ report: report(), source: "server", email: "gone@example.com" });
  await fix();
  assert.deepEqual(sent.map((email) => email.to), [CLIENT]);
  assert.match(sent[0].text, /We've fixed it/);
  assert.equal((await onlyError()).fixCommit, COMMIT);
  const [flag] = await database.select().from(flags);
  await errorFixed(flag, COMMIT);
  assert.equal(sent.length, 1);
});

test("a fix that isn't live tells the founders and no client", async () => {
  await keepError({ report: report(), source: "server", email: CLIENT });
  const [waiting] = await waitingClaudeFlags();
  await claimClaudeFlag(waiting.id);
  await tellAboutError((await reportClaudeFlag(waiting.id, "needs_founder", "It has no test."))!, undefined);
  assert.equal(sent.length, 0);
  assert.match(founders[0], /^Needs you/);
});

test("an email that was refused can go out with the next report", async () => {
  await keepError({ report: report(), source: "server", email: CLIENT });
  refuse = true;
  await fix();
  const [person] = await database.select().from(customerErrorPeople);
  assert.equal(person.toldAt, null);
});

test("a fixed error that comes back opens a new card, and a dismissed one doesn't", async () => {
  await keepError({ report: report(), source: "server", email: CLIENT });
  await fix();
  await forgetCaps();
  await keepError({ report: report(), source: "server", email: CLIENT });
  assert.equal((await database.select().from(flags)).length, 2);
  assert.equal((await onlyError()).fixedAt, null);
  await database.update(flags).set({ status: "closed" }).where(eq(flags.status, "open"));
  await forgetCaps();
  await keepError({ report: report(), source: "server", email: CLIENT });
  assert.equal((await database.select().from(flags)).length, 2);
});

test("an error our code caught is kept, and keeping one never throws", async () => {
  await keepHandledError(new Error("Stripe is down"), "/portal/billing/[slug]", CLIENT);
  assert.equal((await onlyError()).route, "/portal/billing/[slug]");
  await keepHandledError(Object.create(null, { message: { get: () => { throw new Error("no"); } } }), "/portal");
});

test("old errors are deleted with the people they happened to, and their text leaves the card", async () => {
  await keepError({ report: report(), source: "server", email: CLIENT });
  assert.equal(await deleteOldErrors(new Date()), 0);
  assert.match((await database.select().from(flags))[0].details, /not a function/);
  assert.equal(await deleteOldErrors(new Date(Date.now() + 91 * 24 * 60 * 60 * 1000)), 1);
  assert.equal((await database.select().from(customerErrorPeople)).length, 0);
  assert.equal((await database.select().from(flags))[0].details, "");
});
