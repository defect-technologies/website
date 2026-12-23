/**
 * The /start form keeps every request: a caught one is held for a founder, never dropped.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, describe, it, mock } from "node:test";
import { startEmptyTestDatabase } from "../../server/emptyTestDatabase";
import { inboundRequests, portalFailedSignIns } from "../../server/db/schema";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

let emails: string[] = [];

mock.module("server-only", { namedExports: {} });
mock.module("next/headers", { namedExports: { headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }), cookies: async () => ({ get: () => undefined }) } });
mock.module("../../server/flags/notify", {
  namedExports: {
    emailFounders: async (subject: string) => {
      emails.push(subject);
    },
    alertFounders: async () => {},
  },
});

const closeDatabase = await startEmptyTestDatabase();
const { db } = await import("../../server/db/client");
const { submitRequest } = await import("./actions");
const { openFromPeople } = await import("../../server/inbound/requests");
const { listInbound, inboundForBot } = await import("../../server/bots/inbound");

const FIELDS = { businessName: "Sunrise Bakery", name: "Maria", email: "maria@bakery.example", website: "sunrisebakery.com", elapsed: "20000" };

function submit(extra: Record<string, string> = {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries({ ...FIELDS, ...extra })) form.set(name, value);
  return submitRequest({ state: "idle" }, form);
}

const rows = async () => (await db()).select().from(inboundRequests);
const SENT = { state: "sent", email: FIELDS.email };

beforeEach(async () => {
  emails = [];
  await (await db()).delete(inboundRequests);
  await (await db()).delete(portalFailedSignIns);
});

after(closeDatabase);

describe("the request form", () => {
  it("treats a filled company field as a person", async () => {
    assert.deepEqual(await submit({ company: "Sunrise Bakery LLC" }), SENT);
    assert.deepEqual((await rows()).map((row) => row.kind), ["request"]);
  });

  for (const [what, extra] of [["a filled hidden field", { hp_check: "x" }], ["a very fast send", { elapsed: "100" }]] as const) {
    it(`holds ${what} for review`, async () => {
      assert.deepEqual(await submit(extra), SENT);
      const [held] = await rows();
      assert.equal(held.kind, "held");
      assert.equal(held.email, FIELDS.email);
      assert.ok(held.reason);
      assert.deepEqual(emails, ["A form was held for review"]);
    });
  }

  it("takes three requests an hour from one address", async () => {
    for (let attempt = 0; attempt < 3; attempt++) assert.deepEqual(await submit(), SENT);
    assert.deepEqual(await submit(), { state: "busy" });
  });

  it("creates three requests when ten arrive together", async () => {
    await Promise.all(Array.from({ length: 10 }, () => submit()));
    assert.equal((await rows()).length, 3);
  });

  it("holds a request over the day's total", async () => {
    await (await db()).insert(portalFailedSignIns).values(Array.from({ length: 50 }, () => ({ email: "start-day" })));
    assert.deepEqual(await submit(), SENT);
    assert.deepEqual((await rows()).map((row) => [row.kind, row.reason]), [["held", "Over the day's limit"]]);
  });

  it("tells the founders about a person over the day's total, after a spam catch too", async () => {
    await submit({ hp_check: "x" });
    await (await db()).insert(portalFailedSignIns).values(Array.from({ length: 50 }, () => ({ email: "start-day" })));
    await submit();
    assert.deepEqual(emails, ["A form was held for review", "Someone is waiting for your answer"]);
  });

  it("shows held rows to founders and never to a bot", async () => {
    await submit({ hp_check: "x" });
    const [held] = await openFromPeople(["held"]);
    const key = { bot: "client_care" } as never;
    assert.deepEqual((await listInbound(key, { status: "open" })).inbound, []);
    await assert.rejects(inboundForBot(key, held.id), /Nothing in the inbound list/);
  });
});
