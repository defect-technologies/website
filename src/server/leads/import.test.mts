/**
 * New slugs must pass the site kit's slug rule, and a lead that already has a slug keeps it.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", {});
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

after(await startEmptyTestDatabase());
const { addLeadRows, uniqueSlug } = await import("./import");
const { db } = await import("../db/client");
const { businesses, doNotContact } = await import("../db/schema");

const KIT_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

test("a name cut at a word break does not leave a dash at the end of the slug", () => {
  const slug = uniqueSlug(`${"a".repeat(47)} bcd`, new Set());
  assert.match(slug, KIT_SLUG);
  assert.equal(slug, "a".repeat(47));
});

test("a taken slug gets a number that still passes the kit rule", () => {
  const name = `${"a".repeat(47)} bcd`;
  const taken = new Set<string>();
  uniqueSlug(name, taken);
  assert.match(uniqueSlug(name, taken), KIT_SLUG);
});

test("ordinary names keep the slug they always had", () => {
  assert.equal(uniqueSlug("Joe's Plumbing & Heating", new Set()), "joe-s-plumbing-heating");
  assert.equal(uniqueSlug("!!!", new Set()), "business");
});

test("a name that is one of our own subdomains gets a number", () => {
  assert.equal(uniqueSlug("Send", new Set()), "send-2");
  assert.equal(uniqueSlug("WWW", new Set()), "www-2");
});

test("a row on the do-not-contact list is skipped, not stored as opted out", async () => {
  await (await db()).insert(doNotContact).values({ domain: "gone-cafe.example", reason: "asked to be deleted" });
  const rows = [
    { business_name: "Gone Cafe", website: "https://gone-cafe.example", email: "hi@gone-cafe.example" },
    { business_name: "New Cafe", website: "https://new-cafe.example", email: "hi@new-cafe.example" },
  ];
  assert.deepEqual(await addLeadRows(rows), { added: 1, skipped: 1 });
  assert.deepEqual((await (await db()).select().from(businesses)).map((business) => business.businessName), ["New Cafe"]);
});
