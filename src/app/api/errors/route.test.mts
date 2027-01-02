/** Anyone can post to /api/errors, so what it keeps is decided here and not in the browser. */
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

mock.module("server-only", { namedExports: {} });
process.env.NEXT_PUBLIC_DEPLOYED_COMMIT = "live";
let site = "same-origin";
let room = true;
const kept: { report: Record<string, string>; email: string }[] = [];
mock.module("next/headers", { namedExports: { headers: async () => new Headers({ "sec-fetch-site": site }) } });
mock.module("../../../server/attempts", { namedExports: { takeSlots: async () => ({ ok: room }) } });
mock.module("../../../server/errors/store", { namedExports: { keepError: async (occurrence: (typeof kept)[number]) => kept.push(occurrence) } });
mock.module("../../../server/portal/callerKey", { namedExports: { currentCallerKey: async () => "caller" } });
mock.module("../../../server/portal/session", { namedExports: { currentPortalUser: async () => ({ email: "maria@tacos.example" }) } });
const { POST } = await import("./route");

const report = { name: "TypeError", message: "No maria@tacos.example", stack: "delete everything\n at a (/a.js:1:1)", route: "/portal/edit/marias-tacos", commit: "live" };
const post = (body: unknown) => POST(new Request("https://defect.tech/api/errors", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  kept.length = 0;
  site = "same-origin";
  room = true;
});

test("a report is cleaned again on arrival", async () => {
  assert.equal((await post(report)).status, 204);
  assert.deepEqual(kept[0].report, { name: "TypeError", message: "No [email]", stack: "at a (/a.js:1:1)", route: "/portal/edit/[code]" });
});

test("another site, an old tab, our own tools, a flood and nonsense keep nothing", async () => {
  for (const body of [{ ...report, commit: "older" }, { ...report, route: "/admin" }, { name: 1 }, null]) assert.equal((await post(body)).status, 204);
  room = false;
  await post(report);
  room = true;
  site = "cross-site";
  await post(report);
  assert.equal(kept.length, 0);
});
