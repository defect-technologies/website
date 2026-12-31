/** Nothing is designed or built for a business we can't write to, whoever asked for it, until someone adds an address. */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { db } = await import("../db/client");
const { businesses, previewJobs } = await import("../db/schema");
const { claimNextJob, leadsWaitingToBuild, nextLeadToBuild, queuedPreviewJobs, requestPreview } = await import("../runner/jobs");
const { runnerStatus } = await import("../runner/status");
const { addAddress } = await import("./addAddress");
const { businessById, optOut } = await import("./businesses");
const { queueSite } = await import("./queueSite");
const { isReachable } = await import("./reachable");
const database = await db();

let made = 0;
async function lead(fields: Record<string, unknown> = {}) {
  made += 1;
  const [row] = await database
    .insert(businesses)
    .values({ businessName: `Lead ${made}`, slug: `reach-${made}`, linkCode: `reach-${made}`, website: `https://reach-${made}.example`, ...fields } as never)
    .returning();
  return row;
}

beforeEach(async () => {
  await database.delete(previewJobs);
  await database.update(businesses).set({ stage: "lost" });
});

test("a build a founder asks for waits, and starts once the business has an address", async () => {
  const found = await lead();
  const { job } = await requestPreview(found, "one@example.com", "Use their red.");
  assert.equal(await claimNextJob("runner-1"), null);
  assert.deepEqual(await queuedPreviewJobs(), []);
  assert.deepEqual((await runnerStatus()).queue, [], "it has no place in the queue the admin shows");

  assert.equal(await addAddress(found, " Hello@Reach.example ", "one@example.com"), null);
  assert.equal((await businessById(found.id))?.email, "hello@reach.example");
  const claimed = await claimNextJob("runner-1");
  assert.equal(claimed?.id, job.id);
  assert.equal(claimed?.note, "Use their red.");
});

test("a held build doesn't hold up the ones behind it", async () => {
  await requestPreview(await lead(), "one@example.com");
  const { job } = await requestPreview(await lead({ email: "owner@behind.example" }), "one@example.com");
  assert.equal((await claimNextJob("runner-1"))?.id, job.id);
});

test("the query and the function agree on who can be written to", async () => {
  const cases: [Record<string, unknown>, boolean][] = [
    [{}, false],
    [{ email: "a@case.example" }, true],
    [{ email: "Gone@case.example", bouncedEmail: "gone@case.example" }, false],
    [{ email: "new@case.example", bouncedEmail: "gone@case.example" }, true],
    [{ ownerEmail: "owner@case.example" }, true],
    [{ repliedAt: new Date() }, true],
    [{ paidAt: new Date() }, true],
  ];
  for (const [fields, expected] of cases) {
    await database.delete(previewJobs);
    const row = await lead(fields);
    await requestPreview(row, "one@example.com");
    assert.equal(isReachable(row), expected, JSON.stringify(fields));
    assert.equal(Boolean(await claimNextJob("runner-1")), expected, JSON.stringify(fields));
  }
});

test("the runner doesn't start a business whose address bounced", async () => {
  await lead({ email: "gone@bounce.example", bouncedEmail: "gone@bounce.example" });
  assert.equal(await nextLeadToBuild(), null);
  assert.equal(await leadsWaitingToBuild(), 0);
});

test("an address we could not write to is refused", async () => {
  const found = await lead({ bouncedEmail: "gone@refused.example" });
  assert.match((await addAddress(found, "not an address", "one@example.com")) ?? "", /full email address/);
  assert.match((await addAddress(found, "gone@refused.example", "one@example.com")) ?? "", /bounced/);
  await optOut(await lead({ email: "owner@optedout.example" }), "asked");
  assert.match((await addAddress(found, "office@optedout.example", "one@example.com")) ?? "", /opted out/);
  await lead({ email: "shared@gmail.com", firstSentAt: new Date() });
  assert.match((await addAddress(found, "shared@gmail.com", "one@example.com")) ?? "", /another business/);
  assert.equal((await businessById(found.id))?.email, "");
});

test("a site queued by its website says when it waits for an address, and takes one", async () => {
  const held = await queueSite({ website: "https://held.example", requestedBy: "claude" });
  assert.equal(held.waitsForAddress, true);
  const again = await queueSite({ website: "https://held.example", email: "hi@held.example", requestedBy: "claude" });
  assert.equal(again.waitsForAddress, false);
  assert.equal((await claimNextJob("runner-1"))?.id, held.job.id);
});
