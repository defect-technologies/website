/**
 * What must never happen around a test business: a real one launching without a payment, an email going out for a test,
 * a test counting as a client, or a takedown deleting any project but the test's own. Vercel is faked.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { claim, closeDatabase, database, jobsOf, lead, leadNow, poll, resetQueue, succeed } from "../runner/queueTestSetup.mjs";

const FOUNDER = { email: "boris@defect.tech", name: "Boris" };
let emails = 0;
const send = async () => {
  emails += 1;
  throw new Error("An email went out.");
};
mock.module(new URL("../auth/session.ts", import.meta.url).href, { namedExports: { requireFounder: async () => FOUNDER, currentFounder: async () => FOUNDER, isFounder: () => true } });
mock.module(new URL("../moved.ts", import.meta.url).href, { namedExports: { followBusiness: async () => {}, followedBusiness: async () => null } });
mock.module(new URL("../mail/outbox.ts", import.meta.url).href, {
  namedExports: { deliver: send, deliverExactly: send, deliverCold: send, coldMailboxes: async () => null, connectedMailboxes: async () => [], sendingMailbox: async () => null, NoSendingInbox: class extends Error {} },
});

const { eq } = await import("drizzle-orm");
const { businesses, clientSites } = await import("../db/schema");
const { createTestBusiness } = await import("./testBusinesses");
const { takeDownTest } = await import("./takeDownTest");
const { stageCounts, updateBusiness } = await import("./businesses");
const { reportDone } = await import("../runner/api");
const { pipeline } = await import("../pipeline");
const { launchSiteAction } = await import("@/app/admin/(panel)/sites/actions");
const { sendWelcome } = await import("../onboarding/welcome");
const { sendReply } = await import("../mail/threads");
const { sendOutreach } = await import("../outreach/send");

after(closeDatabase);
beforeEach(async () => {
  emails = 0;
  await resetQueue();
});

const makeTest = () => createTestBusiness({ name: "Harbor Bakery", website: "", note: "Two pages." }, FOUNDER.email);

async function pressLaunch(id: string) {
  const form = new FormData();
  form.set("id", id);
  await launchSiteAction(form);
  return (await jobsOf(id)).filter((job) => job.kind === "launch").length;
}

test("only a business made as a test launches without a payment", async () => {
  const real = await lead({ previewUrl: "https://real-abc.preview.defect.tech", stage: "preview_built" });
  await assert.rejects(updateBusiness(real.id, { source: "test" } as never));
  assert.equal(await pressLaunch(real.id), 0);

  const made = await makeTest();
  assert.equal(await pressLaunch(made.id), 0, "nothing is built yet");
  await succeed((await claim()).job.id);
  assert.equal(await pressLaunch(made.id), 1);
});

test("no email goes out for a test, even one that somehow has an address", async () => {
  const made = await makeTest();
  await updateBusiness(made.id, { email: "owner@harbor.example" });
  assert.equal((await leadNow(made.id)).email, "");

  await database.update(businesses).set({ email: "owner@harbor.example", stage: "preview_built", previewUrl: "https://harbor-abc.preview.defect.tech" }).where(eq(businesses.id, made.id));
  const addressed = await leadNow(made.id);
  assert.equal((await sendOutreach("first", made.id, FOUNDER)).ok, false);
  assert.equal((await sendReply(made.id, "Hello", FOUNDER)).ok, false);
  await assert.rejects(sendWelcome(addressed, addressed.email), /test business/);
  assert.equal(emails, 0);
});

test("a launched test is live at our free address and counts as no lead, client or live site", async () => {
  const before = await stageCounts();
  const made = await makeTest();
  await succeed((await claim()).job.id);
  await pressLaunch(made.id);
  const launch = (await poll()) as unknown as { job: { id: string }; launch: { domain: string } };
  assert.equal(launch.launch.domain, `${made.slug}.defect.tech`);
  await reportDone(launch.job.id, { status: "done", business: undefined, launch: { projectId: "prj", liveUrl: "https://site.vercel.app", records: [] } });

  const now = await leadNow(made.id);
  assert.deepEqual([now.siteUrl, now.paidAt, Boolean(now.launchedAt)], [`https://${made.slug}.defect.tech`, null, true]);
  assert.deepEqual(await stageCounts(), before);
  assert.deepEqual(await database.select().from(clientSites), []);
  const { rows, tests } = await pipeline();
  assert.equal(rows.some((row) => row.business.id === made.id), false);
  assert.equal(tests.find((row) => row.business.id === made.id)?.place.cause, "live_test");
});

test("a takedown deletes only the test's own project", async (t) => {
  Object.assign(process.env, { VERCEL_TOKEN: "test-token", VERCEL_TEAM_ID: "team" });
  const made = await makeTest();
  await succeed((await claim()).job.id);
  const names: Record<string, string> = { prj_own: `site-${made.slug}`, prj_other: "site-a-client" };
  const deleted: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    const id = new URL(url).pathname.split("/").at(-1)!;
    if (init?.method === "DELETE") deleted.push(id);
    return init?.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ name: names[id] });
  });
  const live = (vercelProjectId: string) => ({ vercelProjectId, siteUrl: "https://live.defect.tech", launchedAt: new Date() });

  const real = await lead(live("prj_other"));
  assert.equal((await takeDownTest(real, FOUNDER.email)).ok, false);
  await updateBusiness(made.id, live("prj_other"));
  assert.equal((await takeDownTest(await leadNow(made.id), FOUNDER.email)).ok, false);
  assert.deepEqual(deleted, []);

  await updateBusiness(made.id, live("prj_own"));
  assert.deepEqual(await takeDownTest(await leadNow(made.id), FOUNDER.email), { ok: true });
  assert.deepEqual(deleted, ["prj_own"]);
  const now = await leadNow(made.id);
  assert.deepEqual([now.vercelProjectId, now.siteUrl, now.launchedAt], ["", "", null]);
});
