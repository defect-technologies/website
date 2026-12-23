/**
 * The sign-in caps hold when requests arrive together, and public requests leave part of the day's email allowance.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";
import { portalFailedSignIns, portalLinks } from "../db/schema";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

let sendFails = false;
let notices: string[] = [];

mock.module("server-only", { namedExports: {} });
mock.module("next/headers", { namedExports: { cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) } });
mock.module("../editor/linkSender", {
  namedExports: {
    emailReady: () => true,
    sendPlainEmail: async () => {
      if (sendFails) throw new Error("the daily quota is used up");
    },
  },
});
mock.module("../flags/founderNotice", {
  namedExports: {
    tellFoundersOncePerDay: async (topic: string) => {
      notices.push(topic);
    },
  },
});

const OWNER = "owner@budget.example";
const PASSWORD = "correct horse battery";

const closeDatabase = await startEmptyTestDatabase();
const { db } = await import("../db/client");
const { addClientSite } = await import("../sites/clientSites");
const { emailPortalLink, signInWithPassword, setPassword } = await import("./accounts");

const owners = Array.from({ length: 11 }, (_, index) => `owner${index}@budget.example`);

before(async () => {
  for (const [index, ownerEmail] of [OWNER, ...owners].entries()) {
    assert.ok(await addClientSite({ slug: `budget-${index}`, ownerEmail, url: `https://budget-${index}.example`, businessId: null, createdBy: "test" }));
  }
  await setPassword(OWNER, "", PASSWORD);
});

beforeEach(async () => {
  sendFails = false;
  notices = [];
  const database = await db();
  await database.delete(portalLinks);
  await database.delete(portalFailedSignIns);
});

after(async () => {
  await closeDatabase();
});

const linkCount = async () => (await (await db()).select().from(portalLinks)).length;
const useBudget = async (count: number) => (await db()).insert(portalFailedSignIns).values(Array.from({ length: count }, () => ({ email: "link-budget" })));

describe("requests that arrive together", () => {
  it("checks at most five passwords for one caller", async () => {
    const guesses = [...Array.from({ length: 50 }, () => "wrong password"), PASSWORD];
    const results = await Promise.all(guesses.map((guess) => signInWithPassword(OWNER, guess, "caller-a")));
    assert.equal(results.filter((result) => result !== "locked").length, 5);
    assert.equal(results.at(-1), "locked");
  });

  it("sends one owner at most ten links in a quarter hour", async () => {
    await Promise.all(Array.from({ length: 40 }, (_, caller) => emailPortalLink(OWNER, "/portal", `caller-${caller}`)));
    assert.equal(await linkCount(), 10);
  });
});

describe("the day's link allowance", () => {
  it("leaves no row behind after a correct sign-in", async () => {
    assert.equal(await signInWithPassword(OWNER, PASSWORD, "caller-a"), "signed-in");
    assert.equal((await (await db()).select().from(portalFailedSignIns)).length, 0);
  });

  it("limits one visitor across many addresses", async () => {
    for (const email of owners.slice(0, 10)) assert.equal(await emailPortalLink(email, "/portal", "caller-a"), "sent");
    assert.equal(await emailPortalLink(owners[10], "/portal", "caller-a"), "limited");
  });

  it("does not spend the allowance on an address with no site", async () => {
    assert.equal(await emailPortalLink("stranger@budget.example", "/portal", "caller-a"), "sent");
    assert.equal((await (await db()).select().from(portalFailedSignIns)).filter((row) => row.email === "link-budget").length, 0);
  });

  it("answers a spent allowance the same way for every address", async () => {
    await useBudget(70);
    for (const email of [OWNER, "stranger@budget.example"]) assert.equal(await emailPortalLink(email, "/portal", "caller-a"), "limited");
    assert.equal(await linkCount(), 0);
  });

  it("warns the founders when the allowance runs low and when it is spent", async () => {
    await useBudget(49);
    await emailPortalLink(OWNER, "/portal");
    assert.deepEqual(notices, ["link-budget-low"]);
    await useBudget(19);
    await emailPortalLink(OWNER, "/portal");
    assert.deepEqual(notices, ["link-budget-low", "link-budget-spent"]);
  });

  it("tells the founders about a refused send without telling the visitor", async () => {
    sendFails = true;
    const error = mock.method(console, "error", () => {});
    assert.equal(await emailPortalLink(OWNER, "/portal"), "sent");
    error.mock.restore();
    assert.deepEqual(notices, ["link-send-failed"]);
  });
});
