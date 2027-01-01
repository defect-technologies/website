import assert from "node:assert/strict";
import { test } from "node:test";
import * as configModule from "../../next.config";

const loaded = configModule.default as typeof configModule.default & { default?: typeof configModule.default };
const nextConfig = loaded.default ?? loaded;

/** The cold-link rules are the ones that name a host. */
async function redirectsWith(env: { OUTREACH_URL?: string; SITE_URL?: string }) {
  const before = { OUTREACH_URL: process.env.OUTREACH_URL, SITE_URL: process.env.SITE_URL };
  Object.assign(process.env, { OUTREACH_URL: "", SITE_URL: "", ...env });
  const redirects = await nextConfig.redirects!();
  Object.assign(process.env, { OUTREACH_URL: before.OUTREACH_URL ?? "", SITE_URL: before.SITE_URL ?? "" });
  return redirects.filter((rule) => rule.has);
}

test("the cold-link host sends the main site's pages home and leaves the links alone", async () => {
  const redirects = await redirectsWith({ OUTREACH_URL: "https://go.example.com", SITE_URL: "https://main.example" });
  assert.deepEqual(redirects.map((rule) => rule.source), ["/", "/start", "/portal/:path*", "/admin/:path*", "/designer/:path*"]);
  for (const rule of redirects) assert.deepEqual(rule.has, [{ type: "host", value: "go.example.com" }]);
  assert.equal(redirects[2].destination, "https://main.example/portal/:path*");
});

test("a cold-link host typed without https still redirects", async () => {
  const redirects = await redirectsWith({ OUTREACH_URL: "go.example.com", SITE_URL: "https://main.example" });
  assert.deepEqual(redirects[0].has, [{ type: "host", value: "go.example.com" }]);
});

test("unset, or on the site's own host, nothing is redirected", async () => {
  assert.deepEqual(await redirectsWith({ SITE_URL: "https://main.example" }), []);
  assert.deepEqual(await redirectsWith({ OUTREACH_URL: "https://main.example", SITE_URL: "https://main.example" }), []);
});

test("an address that ends in a slash goes to the one without, except PostHog's", async () => {
  const rule = (await nextConfig.redirects!()).find((candidate) => candidate.destination === "/:path")!;
  const matches = new RegExp(`^${rule.source.replace(":path", "")}$`);
  for (const path of ["/start/", "/welcome/abc/"]) assert.ok(matches.test(path), path);
  for (const path of ["/", "/start", "/relay/e/", "//elsewhere.example/"]) assert.ok(!matches.test(path), path);
});
