/**
 * A launch keeps a copy of the domain's records and tells the founders about mail or a free address it affects.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { VERCEL_A, type LaunchRecord } from "@/lib/launchRecords";
import { startEmptyTestDatabase } from "../emptyTestDatabase";
import { dnsAnswer, isDnsLookup, type Zone } from "../integrations/dnsStandIn";

mock.module("server-only", { namedExports: {} });
let alerts = 0;
mock.module("../flags/notify", { namedExports: { alertFounders: async () => void (alerts += 1) } });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.EDITOR_SECRET = "test-editor-secret-test-editor-secret";

let zone: Zone = {};
let broken = false;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request) => {
  if (broken) throw new Error("The network is down.");
  const url = new URL(String(input));
  return isDnsLookup(url) ? dnsAnswer(url, zone) : new Response("", { status: 404 });
}) as typeof fetch;

const closeDatabase = await startEmptyTestDatabase();
after(async () => {
  globalThis.fetch = realFetch;
  await closeDatabase();
});
const { eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses, flags, previewJobs } = await import("../db/schema");
const { claimNext, reportDone } = await import("../runner/api");
const { requestPreview } = await import("../runner/jobs");
const { leadDetail } = await import("../bots/leads");
const { portalSitesFor } = await import("../sites/clientSites");
const { goingLiveFor } = await import("../portal/goingLive");
const { resolveFlag } = await import("../bots/flags");
const database = await db();

let made = 0;

async function launch(fields: Record<string, unknown>, records: LaunchRecord[], lead?: typeof businesses.$inferSelect) {
  if (!lead) {
    made += 1;
    [lead] = await database
      .insert(businesses)
      .values({ businessName: "Acme", slug: `acme-${made}`, linkCode: `acme-${made}`, stage: "paid", previewUrl: "https://acme.vercel.app", email: "owner@gmail.com", paidAt: new Date(), ...fields } as never)
      .returning();
  }
  await requestPreview(lead, "test", "", "launch");
  const claim = (await claimNext({ name: "runner" } as never, new Request("https://defect.tech/api/runner/next?can=launch"))) as { job: { id: string } };
  await reportDone(claim.job.id, { status: "done", business: undefined, launch: { projectId: "prj", liveUrl: "https://acme.vercel.app", records } } as never);
  const [now] = await database.select().from(businesses).where(eq(businesses.id, lead.id));
  const [job] = await database.select().from(previewJobs).where(eq(previewJobs.id, claim.job.id));
  return { lead: now, job };
}

const domainCards = (id: string) => database.select().from(flags).where(eq(flags.businessId, id));
const apexRecord = (domain: string): LaunchRecord => ({ host: domain, type: "A", name: "@", value: VERCEL_A });

beforeEach(async () => {
  broken = false;
  zone = { "acme.com A": ["203.0.113.9"], "acme.com MX": ["10 acme.com."] };
  await database.delete(previewJobs);
});

test("a launch saves the old records once, and raises one urgent card when mail depends on the address", async () => {
  const first = await launch({ launchDomain: "acme.com" }, [apexRecord("acme.com")]);
  assert.match(first.lead.dnsBackup, /acme\.com MX 10 acme\.com/);
  zone["acme.com A"] = ["203.0.113.10"];
  const second = await launch({}, [apexRecord("acme.com")], first.lead);
  assert.equal(second.lead.dnsBackup, first.lead.dnsBackup);
  const cards = await domainCards(first.lead.id);
  assert.deepEqual(cards.map((card) => [card.topic, card.priority, card.status]), [["domain", "urgent", "open"]]);

  const detail = await leadDetail({ bot: "onboarding", stages: ["paid"] } as never, first.lead.id);
  assert.deepEqual([detail.launch?.records, detail.launch?.oneClickAt, detail.launch && "emailCheck" in detail.launch && detail.launch.emailCheck], [[], null, "at-risk"]);
});

test("a free address with no DNS raises a card", async () => {
  const { lead } = await launch({}, [{ host: "acme-free.defect.tech", type: "A", name: "@", value: VERCEL_A }]);
  const cards = await domainCards(lead.id);
  assert.deepEqual(cards.map((card) => [card.topic, card.priority]), [["domain", "review"]]);
  assert.equal(lead.dnsBackup, "");
});

test("a lookup that throws never fails the launch", async () => {
  broken = true;
  const { job } = await launch({ launchDomain: "acme.com" }, [apexRecord("acme.com")]);
  assert.equal(job.status, "done");
});

test("mail found at risk after the launch raises one card from the checklist or the bot, and a closed card stays closed", async () => {
  zone = { "acme.com A": ["203.0.113.9"], "acme.com MX": ["1 smtp.google.com."] };
  const { lead } = await launch({ launchDomain: "acme.com" }, [apexRecord("acme.com")]);
  const site = (await portalSitesFor("owner@gmail.com")).find((owned) => owned.businessId === lead.id)!;
  assert.deepEqual(await domainCards(lead.id), []);
  zone["acme.com MX"] = ["10 acme.com."];
  alerts = 0;
  assert.equal((await goingLiveFor(site))?.emailCheck, "at-risk");
  await goingLiveFor(site);
  await leadDetail({ bot: "onboarding", stages: ["paid"] } as never, lead.id);
  const cards = await domainCards(lead.id);
  assert.deepEqual(cards.map((card) => [card.topic, card.priority, card.reports]), [["domain", "urgent", 1]]);
  await resolveFlag(cards[0].id, "closed", "Handled.", "test");
  await goingLiveFor(site);
  assert.equal((await domainCards(lead.id)).length, 1);
  assert.equal(alerts, 1);
});
