/**
 * What a client site may ask defect.tech on an editor's behalf: may this person still edit, and a token to upload a photo.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { SignJWT } from "jose";
import { startEmptyTestDatabase } from "../emptyTestDatabase";

mock.module("server-only", { namedExports: {} });
mock.module("next/headers", { namedExports: { cookies: async () => ({}) } });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
process.env.ADMIN_EMAILS = "founder@defect.example";
process.env.ANTHROPIC_API_KEY = "test-key";
const SHARED = "shared-editor-secret-shared-editor-secret";
process.env.EDITOR_SECRET = SHARED;

const closeDatabase = await startEmptyTestDatabase();
after(closeDatabase);

const { NextRequest } = await import("next/server");
const { addClientSite, changeSiteOwner, clientSite } = await import("./clientSites");
const { addSiteEditor, removeSiteEditor } = await import("./siteEditors");
const { mayEdit } = await import("./access");
const { describePhoto } = await import("./photoWriter");
const access = await import("@/app/api/sites/access/route");
const upload = await import("@/app/api/sites/upload-token/route");

const OWNER = "owner@acme.example";
const EDITOR = "editor@acme.example";
const site = (await addClientSite({ slug: "acme", ownerEmail: OWNER, url: "https://acme.example", businessId: null, createdBy: "test" }))!;
const acme = async () => (await clientSite("acme"))!;

beforeEach(async () => {
  process.env.SITE_IMAGES_READ_WRITE_TOKEN = "vercel_blob_rw_store_secret";
  await changeSiteOwner("acme", OWNER);
  await addSiteEditor(site, EDITOR, "test");
});

async function bearer(type: string, email: string) {
  const token = await new SignJWT({ site: "acme", typ: type }).setProtectedHeader({ alg: "HS256" }).setSubject(email).setExpirationTime("60s").sign(new TextEncoder().encode(SHARED));
  return { authorization: `Bearer ${token}` };
}

const ask = (path: string, headers: Record<string, string>, body?: unknown) =>
  new NextRequest(`https://defect.tech/api/sites/${path}`, { method: "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });

const uploadBody = (pathname: string, multipart = false) => ({ type: "blob.generate-client-token", payload: { pathname, multipart, clientPayload: null } });

async function uploadAs(email: string, body: unknown = uploadBody("sites/acme/bread.jpg")) {
  const response = await upload.POST(ask("upload-token", await bearer("upload", email), body));
  return { status: response.status, body: (await response.json()) as { clientToken?: string } };
}

test("the owner, editors, founders and our bots may edit; nobody else", async () => {
  for (const email of [OWNER, EDITOR, "founder@defect.example", "bot:client-care"]) assert.equal(await mayEdit(await acme(), email), true);
  assert.equal(await mayEdit(await acme(), "stranger@example.com"), false);
});

test("a removed editor and a previous owner lose access", async () => {
  await removeSiteEditor(site.id, EDITOR);
  await changeSiteOwner("acme", "new@acme.example");
  for (const email of [EDITOR, OWNER]) {
    const response = await access.POST(ask("access", await bearer("editor-access", email)));
    assert.deepEqual(await response.json(), { allowed: false });
    assert.equal((await uploadAs(email)).status, 403);
    assert.equal((await describePhoto({ site: "acme", email }, { subject: "photo", image: "https://acme.example/a.jpg", name: "", business: "", textLimit: 0, altLimit: 100 })).status, 403);
  }
});

test("the access route answers a signed request and refuses any other", async () => {
  const allowed = await access.POST(ask("access", await bearer("editor-access", EDITOR)));
  assert.deepEqual([allowed.status, await allowed.json()], [200, { allowed: true, recording: null }]);
  assert.equal((await access.POST(ask("access", {}))).status, 401);
  assert.equal((await access.POST(ask("access", await bearer("upload", EDITOR)))).status, 401);
});

test("an upload token is issued for the site's own folder only", async () => {
  const issued = await uploadAs(EDITOR);
  assert.equal(issued.status, 200);
  assert.match(issued.body.clientToken!, /^vercel_blob_client_store_/);
  for (const body of [uploadBody("sites/other/bread.jpg"), uploadBody("sites/acme/../other/bread.jpg"), uploadBody("sites/acme/bread.svg"), uploadBody("sites/acme/bread.jpg", true), { type: "blob.upload-completed" }, null]) {
    assert.equal((await uploadAs(EDITOR, body)).status, 400);
  }
  assert.equal((await upload.POST(ask("upload-token", await bearer("editor-access", EDITOR), uploadBody("sites/acme/bread.jpg")))).status, 401);
  delete process.env.SITE_IMAGES_READ_WRITE_TOKEN;
  assert.equal((await uploadAs(EDITOR)).status, 503);
});
