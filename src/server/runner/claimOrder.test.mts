/**
 * The order the runner is handed work in: what a founder waits on, then designs to review, and builds only within the cap.
 *
 *   npm test
 *
 * Runs against an in-memory Postgres (PGlite) migrated from drizzle/.
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.ADMIN_EMAILS = "brendan@g.studio";
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.EDITOR_SECRET = "test-editor-secret-test-editor-secret";

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses, designBoards, doNotContact, previewJobs } = await import("../db/schema");
const { askedByFounder, AUTO_QUEUE_ACTOR, builtPreview, buildsToday, failuresInARow, latestJob, launchBlocker, requestPreview, runNext, updateJob } = await import("./jobs");
const { claimNext } = await import("./api");
const { updateRunnerSettings } = await import("./settings");
const { CANCELLED_STEP, NEW_DESIGN_NOTE } = await import("@/lib/previewJobs");
const database = await db();

type Claim = { job: { id: string; note: string }; lead: { id: string; slug: string }; asked?: boolean; boards?: boolean; boardsAgain?: unknown; board?: unknown };

let made = 0;
async function lead(fields: Record<string, unknown> = {}) {
  made += 1;
  const [row] = await database
    .insert(businesses)
    .values({ businessName: `Lead ${made}`, slug: `order-${made}`, linkCode: `order-${made}`, website: `https://order-${made}.example`, email: `owner@order-${made}.example`, ...fields } as never)
    .returning();
  return row;
}

/** The site-kit version the runner in these tests builds on. */
const KIT = "0.17.7";

/** A lead whose preview the runner built on this kit. */
async function builtLead(kitVersion = KIT) {
  const previewUrl = `https://old-${made + 1}.vercel.app`;
  const row = await lead({ previewUrl, stage: "preview_built", previewRequestedAt: new Date() });
  await database.insert(previewJobs).values({ businessId: row.id, requestedBy: "auto-queue", status: "done", previewUrl, kitVersion, finishedAt: new Date(Date.now() - 60_000) });
  return row;
}

async function ask(): Promise<Claim | null> {
  const answer = await claimNext({ name: "runner-1" } as never, new Request(`https://defect.tech/api/runner/next?runner=runner-order&kit=${KIT}`));
  if (answer instanceof Response) return null;
  const claim = answer as Claim;
  await database.update(previewJobs).set({ status: "done", finishedAt: new Date() }).where(eq(previewJobs.id, claim.job.id));
  return claim;
}

async function waitingDesigns(count: number) {
  for (let index = 0; index < count; index++) {
    const owner = await builtLead();
    const [job] = await database.insert(previewJobs).values({ businessId: owner.id, requestedBy: "auto-queue", status: "done" }).returning();
    await database.insert(designBoards).values({ businessId: owner.id, jobId: job.id, options: [], pick: "a" } as never);
  }
}

beforeEach(async () => {
  await database.delete(designBoards);
  await database.delete(previewJobs);
  // Earlier tests' leads stay, out of the runner's reach, since the activity log points at them.
  await database.update(businesses).set({ stage: "lost" });
  await updateRunnerSettings({ dailyCap: 10, autoQueue: true, designBoards: true, mostDesignsWaiting: 20, pausedUntil: null }, "one@example.com");
});

test("a founder's note goes before new designs", async () => {
  await lead();
  const noted = await builtLead();
  await requestPreview(noted, "brendan@g.studio", "The phone number is wrong.");
  assert.equal((await ask())?.lead.id, noted.id);
});

test("only a build a founder asked for is marked as asked, also when the runner retries it, and never one that opted out", async () => {
  const automatic = await lead();
  await requestPreview(automatic, "auto-queue");
  assert.equal((await ask())?.asked, undefined);

  const wanted = await lead();
  await requestPreview(wanted, "auto-queue");
  await requestPreview(wanted, "brendan@g.studio");
  assert.equal((await ask())?.asked, true, "a founder who asks takes over the runner's own pick");
  await requestPreview(wanted, "bot:runner", "The last build failed.");
  assert.equal((await ask())?.asked, true, "the runner's retry is still the founder's build");

  const gone = await lead();
  await requestPreview(gone, "brendan@g.studio");
  await database.update(businesses).set({ stage: "opted_out" }).where(eq(businesses.id, gone.id));
  assert.equal(await ask(), null);
});

test("a claim cancels the build of a do-not-contact business and takes the next, and still serves a client on that list", async () => {
  const blocked = await lead();
  const client = await lead({ stage: "live", paidAt: new Date(), cancelledAt: new Date() });
  const domains = [blocked, client].map((row) => row.email.split("@")[1]);
  await database.insert(doNotContact).values(domains.map((domain) => ({ domain, reason: "asked us to stop" })));
  await requestPreview(blocked, "brendan@g.studio");
  await requestPreview(client, "brendan@g.studio", "Change the phone number.");
  assert.equal((await ask())?.lead.id, client.id);
  const job = await latestJob(blocked.id, "preview");
  assert.deepEqual([job?.status, job?.step], ["failed", CANCELLED_STEP]);
});

test("a founder's request covers the jobs that follow it, and ends when the runner picks the business by itself", async () => {
  const asked = await lead();
  const isTheirs = async (by: string) => {
    const { job } = await requestPreview(asked, by);
    const theirs = await askedByFounder(job);
    await updateJob(job.id, { status: "done", finishedAt: new Date() });
    return theirs;
  };
  const answers = [];
  for (const by of ["brendan@g.studio", "designer@example.com", "bot:runner", AUTO_QUEUE_ACTOR, "bot:runner", "brendan@g.studio"]) answers.push(await isTheirs(by));
  assert.deepEqual(answers, [true, true, true, false, false, true]);
});

test("designs go on past the daily cap, and builds stop at it", async () => {
  await updateRunnerSettings({ dailyCap: 0 }, "one@example.com");
  const noted = await builtLead();
  await requestPreview(noted, "bot:outreach", "The owner asked for a new look.");
  const fresh = await lead();
  assert.equal((await ask())?.lead.id, fresh.id, "another bot's request is built the long way, so it waits for tomorrow, designs don't");
  assert.equal(await ask(), null);
});

test("Claude's usage pause stops designs too", async () => {
  await updateRunnerSettings({ pausedUntil: new Date(Date.now() + 3_600_000).toISOString() }, "one@example.com");
  await lead();
  assert.equal(await ask(), null);
});

test("with design boards off, the daily cap stops new leads too", async () => {
  await updateRunnerSettings({ dailyCap: 0, designBoards: false }, "one@example.com");
  await lead();
  assert.equal(await ask(), null);
});

test("new designs stop once as many wait for a choice as Setup allows, and the runner is told so", async () => {
  await updateRunnerSettings({ mostDesignsWaiting: 2, dailyCap: 0 }, "one@example.com");
  await waitingDesigns(2);
  await lead();
  assert.equal(await ask(), null);
  const answer = (await claimNext({ name: "runner-1" } as never, new Request("https://defect.tech/api/runner/next?runner=runner-order"))) as Response;
  assert.equal(answer.headers.get("X-Runner-Reason"), "2 designs wait for a founder's choice, as many as Settings > Automation allows, so no new ones are drawn.", "not the daily cap");
});

/** A lead whose old preview got new designs, which wait for a choice: the boards job carried "Start a new design." */
async function redesignedLead() {
  const owner = await builtLead();
  const [boardsJob] = await database.insert(previewJobs).values({ businessId: owner.id, requestedBy: "admin", note: NEW_DESIGN_NOTE, status: "done" }).returning();
  const options = ["a", "b", "c"].map((letter) => ({ letter, name: `Direction ${letter}` }));
  const [board] = await database.insert(designBoards).values({ businessId: owner.id, jobId: boardsJob.id, options, pick: null } as never).returning();
  return { owner, board };
}

test("a revision is drawn first, past the cap and the designs waiting", async () => {
  await updateRunnerSettings({ dailyCap: 0, mostDesignsWaiting: 1 }, "one@example.com");
  const { owner, board } = await redesignedLead();
  await requestPreview(owner, "boris.nezlobin@gmail.com", NEW_DESIGN_NOTE);
  await requestPreview(await builtLead(), "bot:outreach", "The owner asked for a new look.");
  const store = await import("../boards/store");
  await store.redrawBoards(board.id, "Fonts too basic.", "boris.nezlobin@gmail.com", { base: "c" });
  const claim = await ask();
  assert.equal(claim?.lead.id, owner.id, "Boris's revision, not another bot's request that waits for the cap");
  assert.deepEqual(claim?.boardsAgain, { feedback: "Fonts too basic.", by: "Boris", base: "c", board: board.id });
  assert.equal(claim?.job.note, NEW_DESIGN_NOTE);
});

test("three new designs with a selected option, and Redraw all, are drawn past the cap like any redraw", async () => {
  await updateRunnerSettings({ dailyCap: 0, mostDesignsWaiting: 1 }, "one@example.com");
  const store = await import("../boards/store");
  const selected = await redesignedLead();
  await requestPreview(selected.owner, "boris.nezlobin@gmail.com", NEW_DESIGN_NOTE);
  await store.redrawBoards(selected.board.id, "B feels the most sophisticated, but its serif is too plain.", "boris.nezlobin@gmail.com", { selected: "b" });
  const first = await ask();
  assert.equal(first?.lead.id, selected.owner.id);
  assert.deepEqual(first?.boardsAgain, { feedback: "B feels the most sophisticated, but its serif is too plain.", by: "Boris", selected: "b", board: selected.board.id });

  const replaced = await redesignedLead();
  await requestPreview(replaced.owner, "boris.nezlobin@gmail.com", NEW_DESIGN_NOTE);
  await store.redrawWaiting("boris.nezlobin@gmail.com");
  const second = await ask();
  assert.equal(second?.lead.id, replaced.owner.id, "Redraw all's jobs are not held back by the daily cap");
  assert.deepEqual(second?.boardsAgain, { feedback: "", by: "Boris", replaced: true, board: replaced.board.id });
});

test("a founder can have a queued build taken next, and one that already started stays where it is", async () => {
  const leads = [await builtLead(), await builtLead(), await builtLead()];
  const jobs = [];
  for (const each of leads) jobs.push((await requestPreview(each, "boris.nezlobin@gmail.com", "Make the hours bigger.")).job);
  assert.equal(await runNext(jobs[2].id), true);
  assert.deepEqual([(await ask())?.lead.id, (await ask())?.lead.id, (await ask())?.lead.id], [leads[2].id, leads[0].id, leads[1].id]);
  assert.equal(await runNext(jobs[1].id), false, "it isn't queued any more");
});

type RepairClaim = Claim & { repair?: boolean };

async function claimed(jobId: string) {
  const [job] = await database.select().from(previewJobs).where(eq(previewJobs.id, jobId));
  return job;
}

test("a repair goes past the daily cap, is kept as a repair, and doesn't use up a build", async () => {
  await updateRunnerSettings({ dailyCap: 1, designBoards: false }, "one@example.com");
  const site = await lead();
  const first = await ask();
  assert.equal(first?.lead.id, site.id, "a new site uses the day's one build");
  assert.equal((await claimed(first!.job.id)).repair, false);
  assert.equal(await buildsToday(), 1);

  const noted = await builtLead();
  await requestPreview(noted, "designer@example.com", "The phone number is wrong.");
  await lead();
  const repair = (await ask()) as RepairClaim | null;
  assert.equal(repair?.lead.id, noted.id, "the designer's notes are repaired past the cap");
  assert.equal(repair?.repair, true);
  assert.equal((await claimed(repair!.job.id)).repair, true, "the job keeps that it was a repair");
  assert.equal(await buildsToday(), 1, "a repair is not a new site");
  assert.equal(await ask(), null, "the new lead still waits for tomorrow");
});

test("the repair decision kept on the job stands when the lead's preview changes later", async () => {
  await updateRunnerSettings({ dailyCap: 5, designBoards: false }, "one@example.com");
  const noted = await builtLead();
  await requestPreview(noted, "brendan@g.studio", "Make the hours bigger.");
  const repair = await ask();
  await database.update(businesses).set({ previewUrl: "" }).where(eq(businesses.id, noted.id));
  assert.equal((await claimed(repair!.job.id)).repair, true);
  assert.equal(await buildsToday(), 0);
});

test("a retry of a failed repair is a repair, and a retry of a new site counts like the site", async () => {
  await updateRunnerSettings({ dailyCap: 0, designBoards: false }, "one@example.com");
  const { RETRY_NOTE, RUNNER_ACTOR } = await import("@/lib/previewJobs");
  const noted = await builtLead();
  await requestPreview(noted, RUNNER_ACTOR, ["The phone number is wrong.", RETRY_NOTE].join("\n\n"));
  const fresh = await lead();
  await requestPreview(fresh, RUNNER_ACTOR, RETRY_NOTE);
  assert.equal((await ask())?.lead.id, noted.id, "the retried repair goes past the cap");
  assert.equal(await ask(), null, "the retried new site waits for tomorrow");
});

test("a note on a site built on an older kit is a full build on the current kit, held to the daily cap", async () => {
  await updateRunnerSettings({ dailyCap: 0, designBoards: false }, "one@example.com");
  const old = await builtLead("0.16.2");
  await requestPreview(old, "brendan@g.studio", "The phone number is wrong.");
  const unknown = await builtLead("");
  await requestPreview(unknown, "brendan@g.studio", "The phone number is wrong.");
  assert.equal(await ask(), null, "neither is a repair, so both wait for tomorrow's builds");

  await updateRunnerSettings({ dailyCap: 5 }, "one@example.com");
  const claim = (await ask()) as RepairClaim | null;
  assert.equal(claim?.lead.id, old.id);
  assert.equal(claim?.repair, undefined, "the runner is told to build it, not repair it");
  assert.equal((await claimed(claim!.job.id)).repair, false);
});

test("Claude's usage pause stops repairs too", async () => {
  await updateRunnerSettings({ dailyCap: 0, pausedUntil: new Date(Date.now() + 3_600_000).toISOString() }, "one@example.com");
  await requestPreview(await builtLead(), "brendan@g.studio", "The phone number is wrong.");
  assert.equal(await ask(), null);
});

test("a launch queued after two previews is claimed first", async () => {
  for (let index = 0; index < 2; index++) await requestPreview(await builtLead(), "brendan@g.studio", "Make the hours bigger.");
  const paid = await builtLead();
  await requestPreview(paid, "brendan@g.studio", "", "launch");
  const claim = (await claimNext({ name: "runner-1" } as never, new Request(`https://defect.tech/api/runner/next?runner=runner-order&kit=${KIT}&can=launch`))) as Claim;
  assert.equal(claim.lead.id, paid.id);
});

test("a retry moved to the front of the queue still counts as the newest job", async () => {
  const site = await lead();
  const earlier = (ago: number) => ({ createdAt: new Date(Date.now() - ago), finishedAt: new Date(Date.now() - ago) });
  await database.insert(previewJobs).values([
    { businessId: site.id, requestedBy: "test", status: "done", ...earlier(120_000) },
    { businessId: site.id, requestedBy: "test", status: "failed", ...earlier(60_000) },
  ]);
  await requestPreview(await builtLead(), "brendan@g.studio", "Make the hours bigger.");
  await database.update(previewJobs).set({ createdAt: new Date(Date.now() - 300_000) }).where(eq(previewJobs.status, "queued"));
  const retry = (await requestPreview(site, "brendan@g.studio", "Try again.")).job;
  assert.equal(await runNext(retry.id), true);
  assert.equal((await latestJob(site.id, "preview"))?.id, retry.id);
  await updateJob(retry.id, { status: "failed", finishedAt: new Date() });
  assert.equal(await failuresInARow(site.id), 2);
});

test("a cancelled client's first launch waits for them to resume, and a live one can still relaunch", async () => {
  const cancelled = await builtLead();
  const unlaunched = { ...cancelled, paidAt: new Date(), cancelledAt: new Date() };
  assert.match(launchBlocker(unlaunched) ?? "", /cancelled/);
  assert.equal(launchBlocker({ ...unlaunched, launchedAt: new Date() }), null);
});

test("a launch queued before the client cancelled is not claimed until they resume", async () => {
  const paid = await builtLead();
  await requestPreview(paid, "brendan@g.studio", "", "launch");
  await database.update(businesses).set({ cancelledAt: new Date() }).where(eq(businesses.id, paid.id));
  await updateRunnerSettings({ autoQueue: false }, "one@example.com");
  const askForLaunch = () => claimNext({ name: "runner-1" } as never, new Request(`https://defect.tech/api/runner/next?runner=runner-order&kit=${KIT}&can=launch`));
  assert.ok((await askForLaunch()) instanceof Response);
  await database.update(businesses).set({ cancelledAt: null }).where(eq(businesses.id, paid.id));
  assert.equal(((await askForLaunch()) as Claim).lead.id, paid.id);
});

test("only an address a finished build of this lead reported is its preview", async () => {
  const site = await builtLead();
  const alias = `https://${site.slug}.preview.defect.tech`;
  await database.insert(previewJobs).values({ businessId: site.id, requestedBy: "test", status: "done", previewUrl: alias, finishedAt: new Date() });
  assert.equal(await builtPreview(site.id, alias), true);
  assert.equal(await builtPreview(site.id, "https://someone-else.vercel.app"), false);
  assert.equal(await builtPreview(site.id, ""), false);
});

test("a lane that only launches takes a launch while a build runs, and never a build", async () => {
  const from = async (query: string) => {
    const answer = await claimNext({ name: "runner-1" } as never, new Request(`https://defect.tech/api/runner/next?kit=${KIT}&${query}`));
    return answer instanceof Response ? null : (answer as Claim).lead.id;
  };
  const launches = "runner=laptop-launch-1&can=launch&only=launch";
  const noted = await builtLead();
  await requestPreview(noted, "brendan@g.studio", "The phone number is wrong.");
  assert.equal(await from(launches), null, "a waiting build is left for the lane that builds");
  assert.equal(await from("runner=laptop"), noted.id);
  const paid = await lead({ previewUrl: "https://paid.vercel.app", stage: "paid", paidAt: new Date() });
  await requestPreview(paid, "owner", "", "launch");
  await updateRunnerSettings({ pausedUntil: new Date(Date.now() + 3600_000).toISOString() }, "one@example.com");
  assert.equal(await from("runner=laptop"), null, "a lane that builds takes no launch, and this one's build was cut off");
  assert.equal(await from(launches), paid.id, "a launch goes ahead through a pause");
  const [job] = await database.select().from(previewJobs).where(eq(previewJobs.businessId, paid.id));
  assert.equal(job.runnerName, "laptop-launch-1");
});
