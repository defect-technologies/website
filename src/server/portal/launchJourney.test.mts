/**
 * The whole way from a preview to a live site: the owner pays, approves, and the runner's launch makes the site theirs.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import { startEmptyTestDatabase } from "../emptyTestDatabase";
import { dnsAnswer, isDnsLookup } from "../integrations/dnsStandIn";
import { stripeStandIn } from "../integrations/stripeStandIn";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.EDITOR_SECRET = "test-editor-secret-test-editor-secret";
process.env.STRIPE_API_KEY = "sk_test_stand_in";
process.env.SITE_URL = "https://defect.tech";

const cookieJar = new Map<string, string>();
mock.module("server-only", { namedExports: {} });
mock.module("next/headers", {
  namedExports: {
    cookies: async () => ({
      get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
      set: (name: string, value: string) => void cookieJar.set(name, value),
      delete: (name: string) => void cookieJar.delete(name),
    }),
  },
});
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("next/navigation", {
  namedExports: {
    redirect: (url: string) => {
      throw new Error(`Redirected to ${url}`);
    },
  },
});
mock.module("../mail/outbox", {
  namedExports: {
    connectedMailboxes: async () => [{ id: "studio", email: "hello@defect.tech" }],
    deliver: async (build: (from: null) => unknown) => ({ mailbox: null, gmailId: "gmail-1", threadId: "thread", headerMessageId: "<id>", email: build(null) }),
  },
});

const stripe = stripeStandIn();
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  if (isDnsLookup(url)) return dnsAnswer(url, {});
  return url.host === "api.stripe.com" ? stripe.fetch(url, init) : new Response("", { status: 404 });
}) as typeof fetch;

const closeDatabase = await startEmptyTestDatabase();
after(async () => {
  globalThis.fetch = realFetch;
  await closeDatabase();
});
const { eq } = await import("drizzle-orm");
const { db } = await import("../db/client");
const { businesses, clientSites } = await import("../db/schema");
const { startCheckoutAction } = await import("@/app/welcome/[code]/actions");
const { finishWelcomeCheckout } = await import("../integrations/stripe");
const { approvePreviewAction } = await import("@/app/portal/actions");
const { signInWithGoogle } = await import("./accounts");
const { claimNext, reportDone } = await import("../runner/api");
const { buildAndLaunchState } = await import("../bots/sites");
const database = await db();

const PREVIEW = "https://bakery-preview.vercel.app";
const OWNER = "owner@bakery.example";

test("payment, approval and launch leave a live site the owner can edit", async () => {
  const [lead] = await database
    .insert(businesses)
    .values({ businessName: "Bakery", slug: "bakery", linkCode: "bakery", previewUrl: PREVIEW, stage: "sent", priceArm: 59, launchDomain: "bakery.example" } as never)
    .returning();
  const leadNow = async () => (await database.select().from(businesses).where(eq(businesses.id, lead.id)))[0]!;

  await startCheckoutAction("bakery");
  stripe.completeCheckout(OWNER);
  assert.equal(await finishWelcomeCheckout(stripe.sessionId, lead), "complete");
  assert.ok((await leadNow()).paidAt);

  assert.equal(await signInWithGoogle(OWNER), true);
  const form = new FormData();
  form.set("site", "bakery");
  await assert.rejects(approvePreviewAction(form), /Redirected to \/portal\?site=bakery/);

  const claim = (await claimNext({ name: "runner" } as never, new Request("https://defect.tech/api/runner/next?can=launch"))) as {
    job: { id: string };
    launch: { domain: string; editorSecret: string; previewUrl: string };
  };
  assert.deepEqual(claim.launch, { domain: "bakery.example", editorSecret: process.env.EDITOR_SECRET, previewUrl: PREVIEW });

  const records = [{ host: "bakery.example", type: "A" as const, name: "@", value: "76.76.21.21" }];
  await reportDone(claim.job.id, { status: "done", business: undefined, launch: { projectId: "prj", liveUrl: "https://bakery.vercel.app", records } } as never);

  const live = await leadNow();
  assert.equal(live.siteUrl, "https://bakery.example");
  assert.ok(live.launchedAt);
  const [site] = await database.select().from(clientSites).where(eq(clientSites.slug, "bakery"));
  assert.deepEqual([site.url, site.ownerEmail], ["https://bakery.example", OWNER]);
  assert.equal((await buildAndLaunchState(live)).launch?.status, "done");
});
