import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { DEFAULT_SETTINGS } from "@/lib/emailTemplate";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.SITE_URL = "https://main.example";

const jar = new Map<string, string>();
mock.module("next/headers", { namedExports: { cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }) } });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
globalThis.fetch = (async () => new Response(null, { status: 200 })) as typeof fetch;

const closeDatabase = await startEmptyTestDatabase();
const { composeBody } = await import("./compose");
const clickRoute = await import("@/app/p/[code]/route");
const notCounted = await import("@/app/not-counted/route");
const { db } = await import("../db/client");
const { businesses } = await import("../db/schema");
after(closeDatabase);

const [business] = await (await db())
  .insert(businesses)
  .values({ slug: "shop", linkCode: "abc123", businessName: "Sunrise Bakery", previewUrl: "https://shop.preview.example", firstSentAt: new Date(), stage: "sent" })
  .returning();
const clicks = async () => (await (await db()).select().from(businesses).where(eq(businesses.id, business.id)))[0].clickCount;
const open = (address: string) => clickRoute.GET(new NextRequest(address), { params: Promise.resolve({ code: "abc123" }) });

beforeEach(() => {
  jar.clear();
  delete process.env.OUTREACH_URL;
});

test("cold email links to the outreach host and a requested one to the site", () => {
  process.env.OUTREACH_URL = "https://go.example.com";
  for (const kind of ["first", "follow_up"] as const) assert.match(composeBody(kind, business, DEFAULT_SETTINGS), /https:\/\/go\.example\.com\/p\/abc123/);
  assert.match(composeBody("requested", business, DEFAULT_SETTINGS), /https:\/\/main\.example\/p\/abc123/);
});

test("an outreach host typed without https still makes a full link", () => {
  process.env.OUTREACH_URL = "go.example.com";
  assert.match(composeBody("first", business, DEFAULT_SETTINGS), /https:\/\/go\.example\.com\/p\/abc123/);
});

test("with no outreach host every link is on the site", () => {
  assert.match(composeBody("first", business, DEFAULT_SETTINGS), /https:\/\/main\.example\/p\/abc123/);
});

test("a browser marked at /not-counted is not counted as the owner", async () => {
  const cookie = notCounted.GET().cookies.get("defect_not_counted");
  assert.ok(cookie?.httpOnly && cookie.maxAge === 365 * 24 * 60 * 60);
  jar.set("defect_not_counted", cookie.value);
  await open("https://go.example.com/p/abc123");
  assert.equal(await clicks(), 0);
  jar.clear();
  await open("https://go.example.com/p/abc123");
  assert.equal(await clicks(), 1);
});

test("a gone preview's page stays on the host the link was opened on", async () => {
  await (await db()).update(businesses).set({ previewGoneAt: new Date() }).where(eq(businesses.id, business.id));
  const response = await open("https://go.example.com/p/abc123");
  assert.equal(response.headers.get("location"), "https://go.example.com/p/abc123/rebuilding");
});

test("a draft saved with the site link still sends once an outreach host is set, and one with no link does not", async () => {
  const { blockers } = await import("./compose");
  const siteDraft = composeBody("first", business, DEFAULT_SETTINGS);
  process.env.OUTREACH_URL = "https://go.example.com";
  const context = { blocked: new Set<string>(), emailed: new Map(), mailboxes: null };
  const lostLink = (body: string) => blockers(business, DEFAULT_SETTINGS, context, body).includes("Put the preview link back in the email.");
  assert.equal(lostLink(siteDraft), false);
  assert.equal(lostLink(composeBody("first", business, DEFAULT_SETTINGS)), false);
  assert.equal(lostLink("Hi there, no thanks"), true);
});
