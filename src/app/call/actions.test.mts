/**
 * A call the booking page won't book by itself reaches a founder, and the visitor is not told it is booked.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, describe, it, mock } from "node:test";
import { startEmptyTestDatabase } from "../../server/emptyTestDatabase";
import { inboundRequests, portalFailedSignIns } from "../../server/db/schema";
import { callDays } from "../../lib/callSlots";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

let added = 0;

mock.module("server-only", { namedExports: {} });
mock.module("next/headers", { namedExports: { headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }), cookies: async () => ({ get: () => undefined }) } });
let emails: string[] = [];
mock.module("../../server/flags/notify", {
  namedExports: {
    emailFounders: async (subject: string) => {
      emails.push(subject);
    },
    alertFounders: async () => {},
  },
});
mock.module("../../server/calls/calendar", {
  namedExports: {
    callSetup: async () => ({ mailbox: { id: "m1" }, calendars: ["founder@defect.example"] }),
    busyTimes: async () => [],
    addCall: async () => {
      added += 1;
    },
  },
});

const closeDatabase = await startEmptyTestDatabase();
const { db } = await import("../../server/db/client");
const { submitCall } = await import("./actions");

const [START] = callDays(Date.now(), []).flatMap((day) => day.slots);
const EMAIL = "pat@bakery.example";

function submit(extra: Record<string, string> = {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries({ start: String(START), name: "Pat Owner", email: EMAIL, note: "Online ordering", ...extra })) form.set(name, value);
  return submitCall({ state: "idle" }, form);
}

const rows = async () => (await db()).select().from(inboundRequests);

beforeEach(async () => {
  added = 0;
  emails = [];
  await (await db()).delete(inboundRequests);
  await (await db()).delete(portalFailedSignIns);
});

after(closeDatabase);

describe("the call booking form", () => {
  it("holds a filled hidden field and books nothing", async () => {
    assert.deepEqual(await submit({ hp_check: "x" }), { state: "received", email: EMAIL });
    assert.equal(added, 0);
    const [held] = await rows();
    assert.deepEqual([held.source, held.kind, held.about], ["call", "held", "Online ordering"]);
    assert.match(held.subject, /^Call for /);
  });

  it("holds a booking over the limit", async () => {
    await (await db()).insert(portalFailedSignIns).values(Array.from({ length: 6 }, () => ({ email: "call-day" })));
    assert.deepEqual(await submit(), { state: "received", email: EMAIL });
    assert.equal(added, 0);
    assert.equal((await rows())[0].reason, "Over the booking limit");
  });

  it("tells the founders about every person over the limit, after a spam catch too", async () => {
    await (await db()).insert(portalFailedSignIns).values(Array.from({ length: 6 }, () => ({ email: "call-day" })));
    await submit({ hp_check: "x" });
    await submit({ hp_check: "x" });
    await submit();
    await submit({ email: "sam@florist.example" });
    assert.deepEqual(emails, ["A form was held for review", "Someone is waiting for your answer", "Someone is waiting for your answer"]);
  });

  it("books an ordinary call", async () => {
    assert.deepEqual(await submit(), { state: "booked", email: EMAIL, start: START });
    assert.equal(added, 1);
  });
});
