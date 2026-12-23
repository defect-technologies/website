/** The inbox list carries the start of each message, never the whole of it. */
import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "./db/schema";

mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("server-only", {});

const pglite = new PGlite();
const database = drizzle(pglite, { schema });
(globalThis as { defectDb?: Promise<unknown> }).defectDb = Promise.resolve(database);

const { inbox } = await import("./inbox");
const long = "We would like to hear more. ".repeat(100);

before(async () => {
  await migrate(database, { migrationsFolder: "drizzle" });
  const [business] = await database.insert(schema.businesses).values({ slug: "a", linkCode: "a", businessName: "A" }).returning();
  await database.insert(schema.messages).values({ businessId: business.id, direction: "in", kind: "reply", fromAddress: "x@example.com", toAddress: "y@example.com", body: long });
  await database.insert(schema.inboundRequests).values({ source: "email", kind: "founder", email: "z@example.org", body: long });
});

after(async () => {
  await pglite.close();
});

test("conversation and request previews are at most 200 characters", async () => {
  const { all } = await inbox();
  assert.deepEqual(all.map((item) => [item.kind, item.preview.length]).sort(), [["request", 200], ["thread", 200]]);
});
