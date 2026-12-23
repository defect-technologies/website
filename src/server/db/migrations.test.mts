import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });

let close: () => Promise<void>;

before(async () => {
  close = await startEmptyTestDatabase();
});
after(() => close());

test("a migrated database stores an automatic message, and new columns start empty", async () => {
  const { db: connect } = await import("./client");
  const { businesses, inboundRequests, messages, previewJobs } = await import("./schema");
  const db = await connect();
  const [business] = await db.insert(businesses).values({ slug: "acme", linkCode: "acme", businessName: "Acme" }).returning();
  const [message] = await db
    .insert(messages)
    .values({ businessId: business.id, direction: "in", kind: "automatic", fromAddress: "owner@acme.com", toAddress: "hello@defect.tech", body: "Out of office" })
    .returning();
  const [job] = await db.insert(previewJobs).values({ businessId: business.id, requestedBy: "test" }).returning();
  const [request] = await db.insert(inboundRequests).values({ source: "email", email: "owner@acme.com" }).returning();

  assert.equal(message.kind, "automatic");
  assert.deepEqual([message.senderCheck, message.attachments, request.attachments], ["", [], []]);
  assert.deepEqual([business.planEndsAt, business.bouncedEmail, business.reportStoppedAt], [null, "", null]);
  assert.deepEqual([job.faults, job.reportingAt, job.nextNote, job.nextNoteBy], [0, null, "", ""]);
});
