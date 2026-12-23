/**
 * A launched site is reached at its own domain once the DNS points at us, and at its Vercel address until then.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { VERCEL_A } from "@/lib/launchRecords";
import { startEmptyTestDatabase } from "../emptyTestDatabase";
import { dnsAnswer, type Zone } from "../integrations/dnsStandIn";

mock.module("server-only", { namedExports: {} });

let zone: Zone = {};
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request) => dnsAnswer(new URL(String(input)), zone)) as typeof fetch;

const closeDatabase = await startEmptyTestDatabase();
after(async () => {
  globalThis.fetch = realFetch;
  await closeDatabase();
});
const { db } = await import("../db/client");
const { businesses, previewJobs } = await import("../db/schema");
const { answeringUrl } = await import("./siteAddress");
const database = await db();

const LIVE = "https://acme.vercel.app";
const result = { projectId: "prj", liveUrl: LIVE, records: [{ host: "acme.com", type: "A", name: "@", value: VERCEL_A }] };

const [lead] = await database.insert(businesses).values({ businessName: "Acme", slug: "acme", linkCode: "acme" } as never).returning();
const site = { url: "https://acme.com", businessId: lead.id };
const launch = (fields: Record<string, unknown>) => database.insert(previewJobs).values({ businessId: lead.id, requestedBy: "test", kind: "launch", ...fields } as never);

beforeEach(async () => {
  zone = {};
  await database.delete(previewJobs);
  await launch({ status: "done", result, finishedAt: new Date(Date.now() - 60_000) });
});

test("the Vercel address answers until the domain points at us", async () => {
  assert.equal(await answeringUrl(site), LIVE);
  zone = { "acme.com A": [VERCEL_A] };
  assert.equal(await answeringUrl(site), "https://acme.com");
});

for (const status of ["queued", "failed"]) {
  test(`a ${status} relaunch leaves the last launch standing`, async () => {
    await launch({ status, finishedAt: status === "failed" ? new Date() : null });
    assert.equal(await answeringUrl(site), LIVE);
  });
}

test("a site added by hand, or not launched yet, keeps its own address", async () => {
  assert.equal(await answeringUrl({ url: "https://board.example", businessId: null }), "https://board.example");
  await database.delete(previewJobs);
  assert.equal(await answeringUrl({ url: "https://old.vercel.app", businessId: lead.id }), "https://old.vercel.app");
});
