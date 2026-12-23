import assert from "node:assert/strict";
import { test } from "node:test";
import { redirect } from "next/navigation";
import { attempt } from "./attempt";

test("an action that throws answers the fallback", async () => {
  assert.equal(await attempt(() => Promise.reject(new Error("offline")), "fallback"), "fallback");
});

test("a redirect still travels to Next", async () => {
  await assert.rejects(attempt(async () => redirect("/admin"), "fallback"), /NEXT_REDIRECT/);
});
