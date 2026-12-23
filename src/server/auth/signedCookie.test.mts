import assert from "node:assert/strict";
import { test, mock } from "node:test";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";

const jar = new Map<string, string>();

mock.module("server-only", { namedExports: {} });
mock.module("next/headers", {
  namedExports: {
    cookies: async () => ({
      get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
      set: (name: string, value: string) => jar.set(name, value),
      delete: (name: string) => jar.delete(name),
    }),
  },
});

const { readSessionCookie, writeSessionCookie } = await import("./signedCookie");

test("a session is good only under the cookie it was written for", async () => {
  await writeSessionCookie({ cookie: "defect_portal", days: 1 }, "owner@bakery.example");
  assert.equal((await readSessionCookie({ cookie: "defect_portal", days: 1 }))?.sub, "owner@bakery.example");
  for (const other of ["defect_admin", "defect_designer"]) {
    jar.set(other, jar.get("defect_portal")!);
    assert.equal(await readSessionCookie({ cookie: other, days: 1 }), null);
  }
});
