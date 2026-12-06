import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });

test("a business queued by its website never asked us, so it gets the cold email and a price before its build", async () => {
  const closeDatabase = await startEmptyTestDatabase();
  const { queueSite } = await import("./queueSite");
  const { firstKindFor } = await import("../outreach/compose");
  const { lead, createdLead, createdJob } = await queueSite({ website: "https://sunrisebakery.example", businessName: "Sunrise Bakery", requestedBy: "claude" });
  assert.equal(createdLead, true);
  assert.equal(createdJob, true);
  assert.equal(lead.source, "queued");
  assert.equal(firstKindFor(lead), "first");
  assert.ok(lead.priceArm === 59 || lead.priceArm === 79);
  await closeDatabase();
});
