/**
 * Once a client's plan has ended, nothing changes or opens their website until they sign up again.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, mock, test } from "node:test";
import { BOT_STAGES } from "@/lib/bots";
import { startEmptyTestDatabase } from "../emptyTestDatabase";
import type { BotKey } from "../db/schema";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.ADMIN_EMAILS = "founder@defect.example";
process.env.ANTHROPIC_API_KEY = "test-key";
process.env.EDITOR_SECRET = "shared-editor-secret-shared-editor-secret";

mock.module("server-only", { namedExports: {} });
mock.module("next/headers", { namedExports: { cookies: async () => ({}) } });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("@/server/portal/session", { namedExports: { currentPortalUser: async () => ({ email: "owner@fern.example" }) } });

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);

const { db } = await import("../db/client");
const { businesses, editorLinks } = await import("../db/schema");
const { addClientSite, clientSite } = await import("./clientSites");
const { mayEdit } = await import("./access");
const { describePhoto } = await import("./photoWriter");
const { inspectSignInLink, spendSignInLink } = await import("../editor/signInLinks");
const { launchBlocker } = await import("../runner/jobs");
const { changeContent, publishChanges, requestCorrections, reviewLink } = await import("../bots/sites");
const { leadDetail, moveStage } = await import("../bots/leads");
const editRoute = await import("@/app/portal/edit/[slug]/route");

const DAY = 24 * 60 * 60 * 1000;
const OWNER = "owner@fern.example";
const careBot = { bot: "client_care", stages: BOT_STAGES.client_care } as unknown as BotKey;
const database = await db();
const [lead] = await database
  .insert(businesses)
  .values({
    slug: "fern",
    linkCode: "ferncode",
    businessName: "Fern Cafe",
    email: OWNER,
    stage: "live",
    previewUrl: "https://fern-preview.example",
    paidAt: new Date(Date.now() - 200 * DAY),
    launchedAt: new Date(Date.now() - 190 * DAY),
    cancelledAt: new Date(Date.now() - 40 * DAY),
    planEndsAt: new Date(Date.now() - 2 * DAY),
  })
  .returning();
const site = (await addClientSite({ slug: "fern", ownerEmail: OWNER, url: "https://fern.example", businessId: lead.id, createdBy: "test" }))!;

test("the owner can no longer edit, while founders and bots can", async () => {
  const found = (await clientSite("fern"))!;
  assert.equal(await mayEdit(found, OWNER), false);
  assert.equal(await mayEdit(found, "founder@defect.example"), true);
  assert.equal(await mayEdit(found, "bot:client-care"), true);
  const reply = await describePhoto({ site: "fern", email: OWNER }, { subject: "photo", image: "https://fern.example/a.jpg", name: "", business: "", textLimit: 0, altLimit: 100 });
  assert.equal(reply.status, 403);
  assert.match(reply.body.ok ? "" : reply.body.message, /plan has ended/);
});

test("an emailed link and the portal open no editor", async () => {
  await database.insert(editorLinks).values({ codeHash: createHash("sha256").update("code").digest("hex"), siteId: site.id, email: OWNER, expiresAt: new Date(Date.now() + DAY) });
  assert.deepEqual(await inspectSignInLink("code"), { state: "expired", slug: "fern", forOwner: false });
  assert.equal(await spendSignInLink("code"), null);

  const response = await editRoute.GET(new Request("https://defect.tech/portal/edit/fern"), { params: Promise.resolve({ slug: "fern" }) });
  assert.match(response.headers.get("location") ?? "", /\/portal\/billing\?site=fern&problem=ended$/);
});

test("the site can't launch, and bots can't change it", async () => {
  assert.equal(launchBlocker(lead), "Their plan has ended, so the site can't launch.");
  const changes = [
    requestCorrections(careBot, lead.id, { request: "New hours" }),
    changeContent(careBot, lead.id, { key: "theme", document: {} }),
    reviewLink(careBot, lead.id),
    publishChanges(careBot, lead.id, {}),
  ];
  for (const change of changes) await assert.rejects(change, { status: 409, message: /plan ended on .*welcomeLink/ });
});

test("bots read when the plan ended, and marking the client lost changes nothing", async () => {
  const { lead: seen } = await leadDetail(careBot, lead.id);
  assert.equal(seen.planEndsAt?.getTime(), lead.planEndsAt?.getTime());
  assert.equal(seen.siteOnlineUntil?.getTime(), lead.planEndsAt!.getTime(), "the paid period ran past the 30 days");

  const reply = await moveStage(careBot, lead.id, { to: "lost" });
  assert.equal(reply.stage, "live");
  assert.equal((await database.select().from(businesses))[0].stage, "live");
});
