/**
 * Text from a website that Postgres refuses to store must not lose the batch it came in.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "./emptyTestDatabase";

mock.module("server-only", { namedExports: {} });

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);
const { db } = await import("./db/client");
const { prospects } = await import("./db/schema");
const { ProspectInput, upsertProspects } = await import("./prospects");
const database = await db();

test("a page title with a null character is stored without it, and the rest of the batch with it", async () => {
  const batch = [
    { website: "https://one.example", page_title: "On\u0000e", audit: { details: [{ "na\u0000me": "a\u0000b", broken: "x\ud800y" }] } },
    { website: "https://two.example", page_title: "Two" },
  ].map((entry) => ProspectInput.parse(entry));
  assert.equal((await upsertProspects(batch)).saved, 2);
  const rows = await database.select().from(prospects).orderBy(prospects.website);
  assert.deepEqual(rows.map((row) => row.pageTitle), ["One", "Two"]);
  assert.deepEqual(rows[0].audit, { details: [{ name: "ab", broken: "x\ufffdy" }] });
});
