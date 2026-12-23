/**
 * The bot publishes only after we emailed the owner a link to every waiting change and the owner wrote back.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("../mail/outbox", {
  namedExports: {
    connectedMailboxes: async () => [{ id: null, email: "hello@defect.tech", lastSyncedAt: new Date() }],
    deliverExactly: async (compose: (from: null) => unknown) => ({ mailbox: null, gmailId: null, threadId: "sent-thread", headerMessageId: "", email: compose(null) }),
    deliver: async (compose: (from: null) => unknown) => ({ mailbox: null, gmailId: null, threadId: "sent-thread", headerMessageId: "", email: compose(null) }),
  },
});
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.EDITOR_SECRET = "test-editor-secret-test-editor-secret";
process.env.SITE_URL = "https://defect.tech";

const OWNER = "owner@acme.example";
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

let proposals: { updatedAt: string }[] = [];
let editorActions: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  if (new URL(String(input)).pathname !== "/edit/api") return new Response("", { status: 404 });
  editorActions.push(JSON.parse(String(init?.body)).action);
  return Response.json({ ok: true, message: "Published.", proposals });
}) as typeof fetch;

const closeDatabase = await startEmptyTestDatabase();
after(async () => {
  globalThis.fetch = realFetch;
  await closeDatabase();
});
const { and, eq, gt } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { activity, businesses, messages, previewJobs } = await import("../db/schema");
const { replyToLead } = await import("./reply");
const { publishChanges, requestLaunch, reviewLink } = await import("./sites");
const { changeSiteOwner, saveLaunchedSite } = await import("../sites/clientSites");
const { addSiteEditor } = await import("../sites/siteEditors");
const database = await db();
const key = { bot: "client_care", stages: ["live"] } as never;

let lead: typeof businesses.$inferSelect;
let made = 0;

beforeEach(async () => {
  made += 1;
  editorActions = [];
  proposals = [{ updatedAt: minutesAgo(60).toISOString() }];
  [lead] = await database
    .insert(businesses)
    .values({ businessName: "Acme", slug: `acme-${made}`, linkCode: `acme-${made}`, stage: "live", previewUrl: "https://seen.vercel.app", ownerEmail: OWNER, launchedAt: new Date(), siteUrl: "https://acme.example" } as never)
    .returning();
  await database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "test", kind: "launch", status: "done", result: { projectId: "prj", liveUrl: "https://live.vercel.app", records: [], approvedPreview: "https://seen.vercel.app" }, finishedAt: minutesAgo(500) });
  await saveLaunchedSite({ slug: lead.slug, ownerEmail: OWNER, url: "https://acme.example", businessId: lead.id, createdBy: "test" });
});

const REVIEW_LINK = () => `https://defect.tech/review/${lead.slug}?token=x`;
const DESIGN_LINK = () => `https://defect.tech/p/${lead.linkCode}`;

const mail = (direction: "in" | "out", address: string, minutes: number, subject = "Your changes", kind?: "automatic", body?: string) =>
  database.insert(messages).values({
    businessId: lead.id,
    direction,
    kind: kind ?? (direction === "in" ? "inbound" : "reply"),
    threadId: `thread-${made}`,
    fromAddress: direction === "in" ? address : "hello@defect.tech",
    toAddress: direction === "in" ? "hello@defect.tech" : address,
    subject,
    body: body ?? (direction === "in" ? "Looks good to me." : `Here they are: ${REVIEW_LINK()}`),
    at: minutesAgo(minutes),
  });

async function isRefused() {
  await assert.rejects(publishChanges(key, lead.id, {}), { status: 409 });
  assert.ok(!editorActions.includes("applyProposal"));
}

test("nothing waiting is answered without asking for approval", async () => {
  proposals = [];
  assert.deepEqual(await publishChanges(key, lead.id, {}), { ok: true, message: "Nothing was waiting for review.", relaunching: false });
});

test("no reply, or a reply from before our email, is not an approval", async () => {
  await mail("out", OWNER, 30);
  await isRefused();
  await mail("in", OWNER, 45);
  await isRefused();
});

test("a reply from a stranger or an editor is not the owner's", async () => {
  await addSiteEditor({ id: (await database.query.clientSites.findFirst({ where: (site, { eq }) => eq(site.slug, lead.slug) }))!.id, ownerEmail: OWNER }, "editor@acme.example", "test");
  await mail("out", OWNER, 30);
  await mail("in", "stranger@example.com", 20);
  await mail("in", "editor@acme.example", 10);
  await isRefused();
});

test("an email to a similar address is not an email to the owner", async () => {
  await mail("out", `not${OWNER}`, 30);
  await mail("in", OWNER, 20);
  await isRefused();
});

test("an automatic reply is not an answer", async () => {
  await mail("out", OWNER, 30);
  await mail("in", OWNER, 20, "Automatic reply: Your changes");
  await isRefused();
});

test("an automatic reply told only by its headers is not an answer", async () => {
  await mail("out", OWNER, 30);
  await mail("in", OWNER, 20, "Thanks for your message", "automatic");
  await isRefused();
});

test("the owner's answer publishes and is logged, even with an automatic reply after it", async () => {
  await mail("out", OWNER, 30);
  await mail("in", OWNER, 20, "Re: Your changes");
  await mail("in", OWNER, 10, "Out of office");
  assert.equal((await publishChanges(key, lead.id, {})).message, "Published.");
  assert.deepEqual(editorActions, ["read", "applyProposal"]);
  const logged = await database.select().from(activity).where(eq(activity.businessId, lead.id));
  assert.equal(logged.find((row) => row.action === "published changes the owner approved")?.detail, 'Their reply: "Looks good to me."');
});

test("a change made after their answer needs a new one", async () => {
  await mail("out", OWNER, 30);
  await mail("in", OWNER, 20);
  proposals.push({ updatedAt: minutesAgo(5).toISOString() });
  await isRefused();
});

test("a new design with no content changes needs an answer since it was built", async () => {
  proposals = [];
  await database.update(businesses).set({ previewUrl: "https://rebuilt.vercel.app" }).where(eq(businesses.id, lead.id));
  await database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "test", status: "done", previewUrl: "https://rebuilt.vercel.app", finishedAt: minutesAgo(15) });
  const publish = () => publishChanges(key, lead.id, { approvedPreview: "https://rebuilt.vercel.app" });
  await mail("out", OWNER, 30);
  await mail("in", OWNER, 20);
  await assert.rejects(publish(), { status: 409 });
  await mail("out", OWNER, 10, "Your new design", undefined, `Have a look: ${DESIGN_LINK()}`);
  await mail("in", OWNER, 5);
  assert.equal((await publish()).relaunching, true);
});

test("an answer to an email without the link, like a monthly report, is not an approval", async () => {
  await mail("out", OWNER, 30, "Your website in November", undefined, "12 people called you from your website.");
  await mail("in", OWNER, 20);
  await isRefused();
  await mail("out", OWNER, 10);
  await isRefused();
  await mail("in", OWNER, 5);
  assert.equal((await publishChanges(key, lead.id, {})).message, "Published.");
});

test("changes and a new design that both wait need both links before the owner's answer", async () => {
  await database.update(businesses).set({ previewUrl: "https://rebuilt.vercel.app" }).where(eq(businesses.id, lead.id));
  await database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "test", status: "done", previewUrl: "https://rebuilt.vercel.app", finishedAt: minutesAgo(40) });
  const publish = () => publishChanges(key, lead.id, { approvedPreview: "https://rebuilt.vercel.app" });
  await mail("out", OWNER, 30);
  await mail("in", OWNER, 20);
  await assert.rejects(publish(), { status: 409 });
  await mail("out", OWNER, 10, "Your new design", undefined, `Have a look: ${DESIGN_LINK()}`);
  await mail("in", OWNER, 5);
  assert.equal((await publish()).relaunching, true);
});

const emailTheClient = (reviewUrl = "") => replyToLead(key, lead.id, { body: `Here is the link to your changes: ${reviewUrl}` });

test("after a change of owner, the review link, our email and the approval are the new owner's", async () => {
  await mail("out", OWNER, 90);
  await changeSiteOwner(lead.slug, "new@acme.example");
  const { url } = await reviewLink(key, lead.id);
  const token = new URL(url).searchParams.get("token")!;
  assert.equal(JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).sub, "new@acme.example");
  assert.equal((await emailTheClient(url)).to, "new@acme.example");
  await mail("in", OWNER, 0);
  await isRefused();
  await mail("in", "new@acme.example", 0);
  assert.equal((await publishChanges(key, lead.id, {})).message, "Published.");
});

test("a change of owner reaches the lead, so mail from the new owner is matched to it", async () => {
  await changeSiteOwner(lead.slug, "New@Acme.example");
  const [updated] = await database.select().from(businesses).where(eq(businesses.id, lead.id));
  assert.equal(updated.ownerEmail, "new@acme.example");
});

test("the client email goes to the site's owner when the lead records someone else", async () => {
  await database.update(businesses).set({ ownerEmail: "payer@acme.example" }).where(eq(businesses.id, lead.id));
  await mail("in", "payer@acme.example", 10);
  assert.equal((await emailTheClient()).to, OWNER);
});

test("a reply that failed Google's sender check is not the owner's answer", async () => {
  await mail("out", OWNER, 30);
  await mail("in", OWNER, 20);
  await database.update(messages).set({ senderCheck: "unverified" }).where(eq(messages.businessId, lead.id));
  await isRefused();
});

test("an unverified yes after the owner's earlier verified reply does not publish", async () => {
  await mail("out", OWNER, 30);
  await mail("in", OWNER, 20);
  await mail("in", OWNER, 10);
  await database.update(messages).set({ senderCheck: "unverified" }).where(and(eq(messages.businessId, lead.id), gt(messages.at, minutesAgo(15))));
  await isRefused();
});

test("a stranger's yes after the owner's earlier reply does not publish", async () => {
  await mail("out", OWNER, 30);
  await mail("in", OWNER, 20);
  await mail("in", "stranger@example.com", 10);
  await isRefused();
});

test("a launch needs the newest email to be the owner's own", async () => {
  const onboarding = { bot: "onboarding", stages: ["paid"] } as never;
  await database.update(businesses).set({ stage: "paid", paidAt: new Date(), website: "https://acme.example" }).where(eq(businesses.id, lead.id));
  const refused = () => assert.rejects(requestLaunch(onboarding, lead.id), { status: 409, message: /couldn't confirm/ });
  await refused();
  await mail("in", "stranger@example.com", 30);
  await refused();
  await mail("in", OWNER, 20);
  await database.update(messages).set({ senderCheck: "unverified" }).where(eq(messages.businessId, lead.id));
  await refused();
  await mail("in", OWNER, 10);
  assert.equal((await requestLaunch(onboarding, lead.id)).ok, true);
});
