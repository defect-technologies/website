/**
 * "Delete this business" leaves no row and no file of an unpaid business, keeps it from being collected again, and
 * refuses a client. Vercel and Blob are faked.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, beforeEach, mock, test } from "node:test";
import { pathToFileURL } from "node:url";

Object.assign(process.env, { VERCEL_TOKEN: "token", VERCEL_TEAM_ID: "team", VERCEL_PREVIEW_PROJECT: "defect-previews", BRAND_FILES_READ_WRITE_TOKEN: "vercel_blob_rw_store_secret" });

let filesDeleted: string[] = [];
let vercelRefuses = false;
// The app's .ts files load the package's CommonJS build, so that is the one to fake.
mock.module(pathToFileURL(createRequire(import.meta.url).resolve("@vercel/blob")).href, {
  namedExports: {
    list: async ({ prefix }: { prefix: string }) => ({ blobs: [{ url: `https://store.example/${prefix}picture.jpg` }], hasMore: false }),
    del: async (urls: string[]) => void filesDeleted.push(...urls),
    put: async () => ({ url: "" }),
  },
});
mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(vercelRefuses ? { error: "no" } : { deployments: [] }), { status: vercelRefuses ? 403 : 200 }));

// Imported after the Blob fake: the setup loads code that would otherwise bind the real client.
const { closeDatabase, database, lead, openFlags, resetQueue } = await import("../runner/queueTestSetup.mjs");
after(closeDatabase);
const { eq, sql } = await import("drizzle-orm");
const schema = await import("../db/schema");
const { activity, businesses, clientSites, doNotContact, flags, fontBans, inboundRequests, previewJobs, prospects, tasteLessons } = schema;
const { eraseBusiness } = await import("./erase");
const { addLeadRows } = await import("./import");
const { upsertProspects, ProspectInput } = await import("../prospects");

beforeEach(async () => {
  await database.delete(fontBans);
  await database.delete(schema.criticAnswers);
  await database.delete(inboundRequests);
  await resetQueue();
  filesDeleted = [];
  vercelRefuses = false;
});

async function rowsIn(table: string): Promise<number> {
  const result = (await database.execute(sql.raw(`select count(*)::int as total from ${table}`))) as unknown as { rows: { total: number }[] };
  return result.rows[0].total;
}

const TABLES_OF_A_BUSINESS = [
  "messages",
  "activity",
  "flags",
  "preview_jobs",
  "brand_files",
  "inspo_photos",
  "spot_checks",
  "preview_reviews",
  "critic_answers",
  "taste_lessons",
  "design_boards",
  "prospects",
  "designer_claims",
  "inbound_requests",
  "client_sites",
];

test("every table that points at a business is one that deleting handles", async () => {
  const result = (await database.execute(sql`
    select distinct uses.table_name as name from information_schema.referential_constraints links
    join information_schema.table_constraints uses on uses.constraint_name = links.constraint_name
    join information_schema.constraint_column_usage target on target.constraint_name = links.unique_constraint_name
    where target.table_name = 'businesses'`)) as unknown as { rows: { name: string }[] };
  assert.deepEqual(result.rows.map((row) => row.name).sort(), [...TABLES_OF_A_BUSINESS].sort());
});

/** A lead with a row in every table that can point at one, and rows that point at those rows. */
async function seeded(fields: Record<string, unknown> = {}) {
  const business = await lead({ stage: "preview_built", placeId: `place-${Math.random()}`, ...fields });
  const businessId = business.id;
  const previewUrl = `https://${business.slug}.preview.defect.tech`;
  await database.update(businesses).set({ previewUrl }).where(eq(businesses.id, businessId));
  const [job] = await database.insert(schema.previewJobs).values({ businessId, requestedBy: "one@example.com", status: "done", previewUrl }).returning();
  const [board] = await database.insert(schema.designBoards).values({ businessId, jobId: job.id, builtJobId: job.id, options: [] }).returning();
  const [flag] = await database.insert(schema.flags).values({ bot: "runner", businessId, priority: "review" }).returning();
  const [designer] = await database.insert(schema.designers).values({ email: `${business.slug}@designer.example`, name: "Dee", addedBy: "one@example.com" }).returning();
  const file = { businessId, size: 1, addedBy: "one@example.com" };
  await database.insert(schema.brandFiles).values({ ...file, url: "https://store.example/brand.png", name: "brand.png", contentType: "image/png" });
  await database.insert(schema.inspoPhotos).values({ ...file, url: "https://store.example/inspo.png" });
  await database.insert(schema.messages).values({ businessId, direction: "in", kind: "inbound", fromAddress: "Partner@Partner-Co.example", toAddress: "hello@defect.tech", body: "Please delete us" });
  await database.insert(schema.activity).values({ businessId, actor: "one@example.com", action: "note" });
  await database.insert(schema.spotChecks).values({ businessId, jobId: job.id, previewUrl });
  await database.insert(schema.previewReviews).values({ businessId, jobId: job.id, previewUrl, verdict: "changes", reviewedBy: "one@example.com" });
  await database.insert(schema.criticAnswers).values({ businessId, jobId: job.id, proposalId: "1", kind: "copy", target: "section", accepted: true, answeredBy: "one@example.com" } as never);
  await database.insert(tasteLessons).values({ text: "Bigger photos", createdBy: "one@example.com", sourceBusinessId: businessId });
  await database.insert(fontBans).values({ family: business.slug, words: "no", by: "one@example.com", boardId: board.id });
  await database.insert(schema.designerClaims).values({ businessId, designerId: designer.id });
  await database.insert(inboundRequests).values([
    { source: "email", email: business.email, businessId },
    { source: "form", kind: "held", email: business.email.toUpperCase() },
    { source: "email", email: "someone@else.example", flagId: flag.id },
  ]);
  await database.insert(prospects).values({ key: `place:${business.placeId}`, placeId: business.placeId, website: business.website, businessId });
  return business;
}

test("after deleting, no row or file is left, and a later search adds nothing", async () => {
  const business = await seeded();
  assert.deepEqual(await eraseBusiness(business, "one@example.com"), { ok: true });

  for (const table of TABLES_OF_A_BUSINESS.filter((name) => !["activity", "flags", "inbound_requests", "taste_lessons"].includes(name))) assert.equal(await rowsIn(table), 0, table);
  assert.equal((await database.select().from(businesses).where(eq(businesses.id, business.id))).length, 0);
  assert.deepEqual((await database.select().from(inboundRequests)).map((row) => [row.email, row.flagId]), [["someone@else.example", null]]);
  assert.deepEqual((await database.select().from(tasteLessons)).map((row) => row.sourceBusinessId), [null]);
  assert.deepEqual((await database.select().from(fontBans)).map((row) => row.boardId), [null]);
  assert.deepEqual(filesDeleted.sort(), ["https://store.example/brand.png", "https://store.example/inspo.png", `https://store.example/boards/${business.id}/picture.jpg`, `https://store.example/repairs/${business.id}/picture.jpg`].sort());

  const blocked = (await database.select().from(doNotContact)).map((row) => row.domain);
  for (const key of [`place:${business.placeId}`, new URL(business.website).host, "partner-co.example"]) assert.ok(blocked.includes(key), key);

  const [card] = await openFlags();
  assert.equal(card.fixer, "boris");
  assert.match(card.details, new RegExp(`ops/erase_lead\\.py ${business.slug} --yes`));
  assert.ok(!card.headline.includes(business.businessName));

  assert.deepEqual(await addLeadRows([{ business_name: business.businessName, email: business.email, website: business.website, place_id: business.placeId! }]), { added: 0, skipped: 1 });
  await upsertProspects([ProspectInput.parse({ place_id: business.placeId, business_name: business.businessName, website: business.website, email: business.email })]);
  assert.equal(await rowsIn("prospects"), 0);
});

test("a client, a running build and a refusal from Vercel each leave everything in place", async () => {
  const paid = await seeded({ paidAt: new Date(), stage: "paid" });
  const favour = await seeded();
  await database.insert(clientSites).values({ slug: favour.slug, ownerEmail: "owner@example.com", url: "https://favour.example", businessId: favour.id, createdBy: "one@example.com" });
  const building = await seeded();
  await database.insert(schema.previewJobs).values({ businessId: building.id, requestedBy: "one@example.com", status: "running" });
  const unlucky = await seeded();
  vercelRefuses = true;
  const before = await rowsIn("messages");

  for (const [business, why] of [[paid, /tax records/], [favour, /tax records/], [building, /build is running/], [unlucky, /Vercel refused/]] as const) {
    const result = await eraseBusiness(business, "one@example.com");
    assert.match(result.ok ? "" : result.error, why);
  }
  assert.equal(await rowsIn("messages"), before);
  assert.deepEqual(filesDeleted, []);
  await database.delete(clientSites);
});

test("of two businesses with Facebook pages, deleting one keeps the other's audit", async () => {
  await database.delete(prospects);
  const gone = await lead({ website: "https://facebook.com/gone-cafe", email: "gone@gmail.com" });
  const kept = await lead({ website: "https://facebook.com/kept-cafe", email: "kept@gmail.com" });
  await database.insert(prospects).values([
    { key: "site:gone", website: gone.website, domain: "facebook.com", businessId: gone.id },
    { key: "site:kept", website: kept.website, domain: "facebook.com", businessId: kept.id },
    { key: "site:mislinked", website: "https://facebook.com/third-cafe", domain: "facebook.com", businessId: gone.id },
  ]);
  assert.deepEqual(await eraseBusiness(gone, "one@example.com"), { ok: true });
  const left = (await database.select().from(prospects)).map((row) => [row.key, row.businessId]).sort();
  assert.deepEqual(left, [["site:kept", kept.id], ["site:mislinked", null]]);
});

const attached = (name: string) => [{ name, contentType: "application/pdf", size: 1, savedUrl: `https://store.example/${name}` }] as never;

test("their unfiled mail goes with its file, card and activity, and a client with the same address keeps theirs", async () => {
  const client = await lead({ email: "shared@gmail.com", paidAt: new Date(), stage: "paid" });
  const gone = await lead({ email: "shared@gmail.com", ownerEmail: "me@gone.example" });
  const [card] = await database.insert(flags).values({ bot: "client_care", priority: "review" }).returning();
  await database.insert(inboundRequests).values([
    { source: "email", email: "shared@gmail.com", businessId: client.id, attachments: attached("client.pdf") },
    { source: "email", kind: "held", email: "shared@gmail.com" },
    { source: "email", kind: "held", email: "Me@Gone.example", attachments: attached("held.pdf"), flagId: card.id },
  ]);
  await database.insert(activity).values([
    { actor: "bot:client_care", action: "sorted an email to hello@ as founder", detail: "me@gone.example: asks about price" },
    { actor: "website form", action: "website request received", detail: "Gone (Me@Gone.example)" },
    { actor: "website form", action: "website request received", detail: "Other (acme@gone.example)" },
  ]);

  assert.deepEqual(await eraseBusiness(gone, "one@example.com"), { ok: true });

  assert.deepEqual((await database.select().from(inboundRequests)).map((row) => row.email).sort(), ["shared@gmail.com", "shared@gmail.com"]);
  assert.ok(filesDeleted.includes("https://store.example/held.pdf"));
  assert.ok(!filesDeleted.includes("https://store.example/client.pdf"));
  assert.equal((await database.select().from(flags).where(eq(flags.id, card.id))).length, 0);
  const named = await database.select().from(activity).where(sql`lower(${activity.detail}) like '%@gone.example%'`);
  assert.deepEqual(named.map((row) => row.detail), ["Other (acme@gone.example)"]);
});

test("a waiting build is cancelled before anything is deleted, so no runner can start it", async () => {
  const business = await seeded();
  await database.insert(previewJobs).values({ businessId: business.id, requestedBy: "one@example.com" });
  vercelRefuses = true;
  assert.equal((await eraseBusiness(business, "one@example.com")).ok, false);
  const waiting = await database.select().from(previewJobs).where(eq(previewJobs.status, "queued"));
  assert.deepEqual(waiting, []);
});
