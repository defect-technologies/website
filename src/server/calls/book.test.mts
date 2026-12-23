/**
 * Booking a call on defect.tech/call: a time is checked again before it's taken.
 *
 *   npm test
 *
 * Runs against an in-memory Postgres (PGlite) migrated from drizzle/, with Google Calendar stood in for.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../db/schema";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
mock.module("server-only", {});

type Span = { start: number; end: number };
let busy: Span[] = [];
let added: { start: number; email: string }[] = [];
let addFails = false;
let emails: { subject: string; body: string }[] = [];

mock.module("../flags/notify", {
  namedExports: {
    emailFounders: async (subject: string, body: string) => {
      emails.push({ subject, body });
    },
  },
});

mock.module("./calendar", {
  namedExports: {
    callSetup: async () => ({ mailbox: { id: "m1" }, calendars: ["brendan@example.com"] }),
    busyTimes: async () => busy,
    addCall: async (_setup: unknown, call: { start: number; email: string }) => {
      if (addFails) throw new Error("Google Calendar answered 403 when adding the call");
      added.push(call);
    },
  },
});

const pglite = new PGlite();
const database = drizzle(pglite, { schema });
(globalThis as { defectDb?: Promise<unknown> }).defectDb = Promise.resolve(database);

const { bookCall, CALLS_ACTOR } = await import("./book");
const { activity, businesses, portalFailedSignIns } = schema;
const { callDays } = await import("../../lib/callSlots");

/** Thursday, Nov 26, 2026, noon in Los Angeles. Monday the 30th at 10 AM is 18:00 UTC. */
const NOW = Date.UTC(2026, 10, 26, 20);
const MONDAY_TEN = Date.UTC(2026, 10, 30, 18);
const call = { start: MONDAY_TEN, name: "Pat Owner", email: "pat@bakery.example", business: "Sunrise Bakery", note: "" };

before(async () => migrate(database, { migrationsFolder: "drizzle" }));
after(async () => pglite.close());
beforeEach(async () => {
  busy = [];
  added = [];
  addFails = false;
  await database.delete(activity);
  emails = [];
  await database.delete(businesses);
  await database.delete(portalFailedSignIns);
});

const logged = () => database.select().from(activity).where(eq(activity.actor, CALLS_ACTOR));

describe("bookCall", () => {
  it("adds a free time and logs it on the owner's business", async () => {
    const [{ id }] = await database
      .insert(businesses)
      .values({ slug: "sunrise", linkCode: "code-sunrise", businessName: "Sunrise Bakery", email: "pat@bakery.example" })
      .returning({ id: businesses.id });
    assert.deepEqual(await bookCall(call, undefined, NOW), { booked: true });
    assert.deepEqual(added.map((entry) => entry.start), [MONDAY_TEN]);
    const [entry] = await logged();
    assert.equal(entry.action, "booked a call");
    assert.equal(entry.businessId, id);
  });

  it("refuses a time that became busy and hands back the times still free", async () => {
    busy = [{ start: MONDAY_TEN, end: MONDAY_TEN + 30 * 60_000 }];
    const outcome = await bookCall(call, undefined, NOW);
    assert.equal(outcome.booked, false);
    assert.equal(outcome.booked === false && outcome.reason, "taken");
    assert.equal(added.length, 0);
  });

  it("refuses a time that was never offered", async () => {
    const outcome = await bookCall({ ...call, start: MONDAY_TEN + 10 * 60_000 }, undefined, NOW);
    assert.equal(outcome.booked === false && outcome.reason, "taken");
  });

  it("flags a failed booking for review", async () => {
    addFails = true;
    assert.deepEqual(await bookCall(call, undefined, NOW), { booked: false, reason: "unavailable" });
    const [entry] = await logged();
    assert.equal(entry.action, "could not book a call");
    assert.equal(entry.priority, "review");
  });
});

const openTimes = callDays(NOW, []).flatMap((day) => day.slots);
const bookNth = (nth: number, email: string, callerKey?: string) => bookCall({ ...call, email, start: openTimes[nth] }, callerKey, NOW);

describe("booking limits", () => {
  const refusedForLimit = { booked: false, reason: "limit" };

  it("stops a third booking for one email in a week", async () => {
    for (const nth of [0, 1]) assert.deepEqual(await bookNth(nth, call.email), { booked: true });
    assert.deepEqual(await bookNth(2, call.email), refusedForLimit);
    assert.equal(added.length, 2);
  });

  it("stops a fourth booking by one caller in a day", async () => {
    for (const nth of [0, 1, 2]) assert.deepEqual(await bookNth(nth, `owner${nth}@bakery.example`, "caller-a"), { booked: true });
    assert.deepEqual(await bookNth(3, "owner3@bakery.example", "caller-a"), refusedForLimit);
  });

  it("stops a seventh booking in a day", async () => {
    for (let nth = 0; nth < 6; nth++) assert.deepEqual(await bookNth(nth, `owner${nth}@bakery.example`), { booked: true });
    assert.deepEqual(await bookNth(6, "owner6@bakery.example"), refusedForLimit);
  });

  it("books one time once when two people ask together", async () => {
    const outcomes = await Promise.all([bookNth(0, "first@bakery.example"), bookNth(0, "second@bakery.example")]);
    assert.equal(added.length, 1);
    const refused = outcomes.find((outcome) => !outcome.booked);
    assert.ok(refused && !refused.booked && refused.reason === "taken");
    assert.ok(!refused.days.flatMap((day) => day.slots).includes(openTimes[0]));
  });

  it("frees the time when the calendar refuses the booking", async () => {
    addFails = true;
    await bookNth(0, call.email);
    addFails = false;
    assert.deepEqual(await bookNth(0, call.email), { booked: true });
  });

  it("tells the founders who booked and what they wrote", async () => {
    await bookCall({ ...call, note: "We need online ordering." }, undefined, NOW);
    assert.equal(emails.length, 1);
    for (const fact of [call.name, call.email, call.business, "We need online ordering."]) assert.ok(emails[0].body.includes(fact), fact);
    assert.match((await logged())[0].detail, /We need online ordering\./);
  });
});
