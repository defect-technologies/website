/**
 * A founder's sign-in forgets a portal destination left over from a client sign-in in the same browser.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";

mock.module("server-only", { namedExports: {} });
mock.module("next/headers", { namedExports: { cookies: async () => ({ set: () => {} }) } });
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
Object.assign(process.env, { GOOGLE_SIGNIN_CLIENT_ID: "id", GOOGLE_SIGNIN_CLIENT_SECRET: "secret", PORTAL_GOOGLE_SIGN_IN: "1", SITE_URL: "https://defect.tech", AUTH_SECRET: "test-only-auth-secret-test-only-auth-secret" });

const { NextRequest } = await import("next/server");
const { GET } = await import("./route");

const cookiesSetBy = async (query: string) => (await GET(new NextRequest(`https://defect.tech/api/auth/google${query}`))).headers.get("set-cookie") ?? "";

test("a founder sign-in expires the portal destination", async () => {
  assert.match(await cookiesSetBy(""), /defect_portal_next=;.*Expires=Thu, 01 Jan 1970/);
});

test("a portal sign-in keeps where the client was going", async () => {
  assert.match(await cookiesSetBy("?portal=/portal"), /defect_portal_next=%2Fportal/);
});
