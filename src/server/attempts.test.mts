/**
 * A slow limiter query holds up only the requests that share its bucket.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";

mock.module("server-only", { namedExports: {} });
mock.module("./db/client", {
  namedExports: {
    db: async () => ({
      insert: () => ({
        values: ({ email }: { email: string }) => ({ returning: () => (email === "stuck" ? new Promise(() => {}) : Promise.resolve([{ id: email }])) }),
      }),
      select: () => ({ from: () => ({ where: async () => [{ count: 1 }] }) }),
    }),
  },
});

const { takeSlots } = await import("./attempts");

const cap = (bucket: string) => ({ bucket, limit: 5, minutes: 1 });
const soon = (work: Promise<unknown>) => Promise.race([work.then(() => "done"), new Promise((resolve) => setTimeout(resolve, 100, "waiting"))]);

test("only requests that share a bucket wait for each other", async () => {
  void takeSlots([cap("stuck")]);
  assert.equal(await soon(takeSlots([cap("unrelated")])), "done");
  assert.equal(await soon(takeSlots([cap("other"), cap("stuck")])), "waiting");
});
