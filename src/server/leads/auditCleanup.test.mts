import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { eq } from "drizzle-orm";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.ENGINE_TOKEN = "engine-test-token";

const closeDatabase = await startEmptyTestDatabase();
const auditRoute = await import("@/app/api/engine/prospects/audit/route");
const cleanupRoute = await import("@/app/api/engine/prospects/cleanup/route");
const { db } = await import("../db/client");
const { activity, businesses, prospects } = await import("../db/schema");
after(closeDatabase);

const auth = { authorization: "Bearer engine-test-token" };

async function clear() {
  for (const table of [activity, prospects, businesses]) await (await db()).delete(table);
}
beforeEach(clear);

test("audit lists unsent leads and waiting prospects, and cleanup updates names/emails without touching render scores", async () => {
  const database = await db();
  const [leadRow] = await database
    .insert(businesses)
    .values({
      slug: "mfd-grooming",
      linkCode: "mfd123",
      businessName: "Yelp",
      website: "https://mfdgrooming.example",
      email: "micah@micahrich.com",
      outdatedScore: 45,
      outdatedSignals: "no_mobile_layout",
      leadType: "email-ready",
    })
    .returning();
  const [leadProspect] = await database
    .insert(prospects)
    .values({
      key: "site:mfdgrooming.example",
      businessName: "Yelp",
      website: "https://mfdgrooming.example",
      domain: "mfdgrooming.example",
      email: "micah@micahrich.com",
      emails: ["micah@micahrich.com", "hello@mfdgrooming.example"],
      leadType: "email-ready",
      outdatedScore: 45,
      siteScore: 55,
      signals: ["no_mobile_layout"],
      businessId: leadRow.id,
    })
    .returning();
  const [waitingProspect] = await database
    .insert(prospects)
    .values({
      key: "site:chain-gym.example",
      businessName: "LA Fitness",
      website: "https://chain-gym.example",
      domain: "chain-gym.example",
      email: "contactus@fitnessintl.com",
      leadType: "email-ready",
      outdatedScore: 60,
      siteScore: 40,
      signals: ["slow_mobile"],
    })
    .returning();

  const leadsRes = await auditRoute.GET(new Request("https://defect.tech/api/engine/prospects/audit?scope=leads", { headers: auth }));
  const leadsJson = await leadsRes.json();
  assert.equal(leadsJson.rows.length, 1);
  assert.equal(leadsJson.rows[0].email, "micah@micahrich.com");

  const waitingRes = await auditRoute.GET(new Request("https://defect.tech/api/engine/prospects/audit?scope=waiting", { headers: auth }));
  const waitingJson = await waitingRes.json();
  assert.equal(waitingJson.rows.length, 1);
  assert.equal(waitingJson.rows[0].prospectId, waitingProspect.id);

  const cleanRes = await cleanupRoute.POST(
    new Request("https://defect.tech/api/engine/prospects/cleanup", {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({
        updates: [
          {
            prospectId: leadProspect.id,
            businessId: leadRow.id,
            businessName: "MFD Grooming",
            email: "hello@mfdgrooming.example",
            emails: ["hello@mfdgrooming.example"],
          },
          {
            prospectId: waitingProspect.id,
            leadType: "chain",
          },
        ],
      }),
    }),
  );
  assert.deepEqual(await cleanRes.json(), { ok: true, prospects: 2, leads: 1 });

  const [afterLead] = await database.select().from(businesses).where(eq(businesses.id, leadRow.id));
  assert.equal(afterLead.businessName, "MFD Grooming");
  assert.equal(afterLead.email, "hello@mfdgrooming.example");
  assert.equal(afterLead.outdatedScore, 45);
  assert.equal(afterLead.outdatedSignals, "no_mobile_layout");

  const [afterWaiting] = await database.select().from(prospects).where(eq(prospects.id, waitingProspect.id));
  assert.equal(afterWaiting.leadType, "chain");
  assert.equal(afterWaiting.email, "");
  assert.equal(afterWaiting.outdatedScore, 60);
});
