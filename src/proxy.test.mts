import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

const send = (path: string, cookie = "", method = "POST") => proxy(new NextRequest(`https://defect.tech${path}`, { method, headers: { cookie, authorization: "Bearer ours" } }));

test("a visitor's event goes to PostHog without our cookies or keys", () => {
  const response = send("/relay/e/?ip=0", "defect_portal=secret");
  assert.equal(response.headers.get("x-middleware-rewrite"), "https://us.i.posthog.com/e/?ip=0");
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  const passedOn = response.headers.get("x-middleware-override-headers")!.split(",");
  assert.ok(passedOn.includes("host"));
  assert.ok(!passedOn.includes("cookie") && !passedOn.includes("authorization"));
});

test("the project's settings are read from PostHog's file host", () => {
  assert.equal(send("/relay/array/phc_abc/config", "", "GET").headers.get("x-middleware-rewrite"), "https://us-assets.i.posthog.com/array/phc_abc/config");
});

test("our own visits are dropped", () => {
  for (const name of ["defect_admin", "defect_designer", "defect_not_counted"]) {
    const response = send("/relay/e/", `${name}=1`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-middleware-rewrite"), null);
  }
});

test("only PostHog's event addresses are passed on", () => {
  assert.equal(send("/relay/api/projects").status, 404);
  assert.equal(send("/relay/e/", "", "GET").status, 404);
});
