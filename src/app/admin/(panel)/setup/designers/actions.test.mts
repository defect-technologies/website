import assert from "node:assert/strict";
import { mock, test } from "node:test";

process.env.AUTH_SECRET ??= "test-only-auth-secret-test-only-auth-secret";
mock.module("server-only", {});
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("../../../../../server/auth/session", { namedExports: { requireFounder: async () => ({ email: "brendan@g.studio" }), isFounder: () => false } });

const { addDesignerAction } = await import("./actions");

test("a refused add gives the typed name and email back", async () => {
  const form = new FormData();
  form.set("name", "Maya");
  form.set("email", "maya at example");
  const state = await addDesignerAction({ problems: [] }, form);
  assert.equal(state.problems.length, 1);
  assert.deepEqual(state.values, { name: "Maya", email: "maya at example" });
});
