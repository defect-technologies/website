/**
 * Each client site is signed for with its own key, and a site's token is only good for that site.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { after, beforeEach, mock, test } from "node:test";
import { jwtVerify, SignJWT } from "jose";
import { derivedSiteKey } from "../../lib/siteKey";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.SITE_URL = "https://defect.tech";
const SHARED = "shared-editor-secret-shared-editor-secret";
const MASTER = "master-editor-secret-master-editor-secret";
const realFetch = globalThis.fetch;
globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch;

const closeDatabase = await startEmptyTestDatabase();
after(async () => {
  globalThis.fetch = realFetch;
  await closeDatabase();
});

const { db } = await import("../db/client");
const { businesses } = await import("../db/schema");
const { enterUrl } = await import("../editor/signInLinks");
const { claimNext } = await import("../runner/api");
const { requestPreview } = await import("../runner/jobs");
const { signSiteToken, siteSecret, verifySiteToken } = await import("./siteKeys");

beforeEach(() => {
  process.env.EDITOR_SECRET = SHARED;
  delete process.env.EDITOR_MASTER_SECRET;
  delete process.env.EDITOR_SHARED_KEY_SITES;
});

const verifies = (token: string, secret: string) =>
  jwtVerify(token, new TextEncoder().encode(secret), { algorithms: ["HS256"] }).then(
    () => true,
    () => false,
  );

async function signInToken(slug: string): Promise<string> {
  return new URL(await enterUrl({ slug, url: `https://${slug}.example`, businessId: null }, "owner@example.com")).searchParams.get("token")!;
}

const forged = (site: string, secret: string) =>
  new SignJWT({ site, typ: "upload" }).setProtectedHeader({ alg: "HS256" }).setSubject("owner@example.com").setExpirationTime("60s").sign(new TextEncoder().encode(secret));

test("with no master secret every site signs with the shared one", async () => {
  assert.equal(await verifies(await signInToken("a"), SHARED), true);
});

test("with the master secret each site has its own key", async () => {
  process.env.EDITOR_MASTER_SECRET = MASTER;
  const token = await signInToken("a");
  assert.equal(await verifies(token, derivedSiteKey(MASTER, "a")), true);
  assert.equal(await verifies(token, SHARED), false);
  assert.equal(await verifies(token, derivedSiteKey(MASTER, "b")), false);
});

test("a listed site keeps the shared key until it is moved", async () => {
  process.env.EDITOR_MASTER_SECRET = MASTER;
  process.env.EDITOR_SHARED_KEY_SITES = "old-site, a";
  assert.equal(await verifies(await signInToken("a"), SHARED), true);
  assert.equal(siteSecret("b"), derivedSiteKey(MASTER, "b"));
  delete process.env.EDITOR_SECRET;
  assert.equal(await signSiteToken({ slug: "a", type: "upload", subject: "owner@example.com", lifetime: "60s" }), null);
});

test("a token is good only for the site whose key signed it", async () => {
  process.env.EDITOR_MASTER_SECRET = MASTER;
  process.env.EDITOR_SHARED_KEY_SITES = "old-site";
  const check = async (site: string, secret: string) => verifySiteToken(`Bearer ${await forged(site, secret)}`, "upload");
  assert.deepEqual(await check("a", derivedSiteKey(MASTER, "a")), { site: "a", email: "owner@example.com" });
  assert.deepEqual(await check("old-site", SHARED), { site: "old-site", email: "owner@example.com" });
  assert.equal(await check("b", derivedSiteKey(MASTER, "a")), null);
  assert.equal(await check("a", SHARED), null);
  assert.equal(await check("../a", SHARED), null);
  assert.equal(await verifySiteToken(`Bearer ${await forged("a", derivedSiteKey(MASTER, "a"))}`, "editor-access"), null);
  assert.equal(await verifySiteToken("Bearer nonsense", "upload"), null);
  assert.equal(await verifySiteToken(null, "upload"), null);
});

test("a launch claim carries only that site's key", async () => {
  process.env.EDITOR_MASTER_SECRET = MASTER;
  const [lead] = await (await db())
    .insert(businesses)
    .values({ businessName: "Acme", slug: "acme", linkCode: "acme", stage: "paid", previewUrl: "https://acme.vercel.app", paidAt: new Date(), launchDomain: "acme.example" } as never)
    .returning();
  await requestPreview(lead, "test", "", "launch");
  const claim = (await claimNext({ name: "runner" } as never, new Request("https://defect.tech/api/runner/next?can=launch"))) as { launch: { editorSecret: string } };
  assert.equal(claim.launch.editorSecret, derivedSiteKey(MASTER, "acme"));
});

test("the key script writes one site's key and refuses a bad slug", () => {
  const run = (slug: string) => spawnSync("node", ["--import", "tsx", "scripts/editor-site-key.mts", slug], { env: { ...process.env, EDITOR_MASTER_SECRET: MASTER }, encoding: "utf8" });
  assert.equal(execFileSync("node", ["--import", "tsx", "scripts/editor-site-key.mts", "acme"], { env: { ...process.env, EDITOR_MASTER_SECRET: MASTER }, encoding: "utf8" }), derivedSiteKey(MASTER, "acme"));
  const refused = run("../acme");
  assert.equal(refused.status, 1);
  assert.equal(refused.stdout, "");
});
