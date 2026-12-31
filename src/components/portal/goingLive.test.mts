/**
 * The owner's launch checklist offers domain settings only when their email is safe, and says where the launch stands.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import * as react from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GoingLive } from "@/server/portal/goingLive";

mock.module("server-only", { namedExports: {} });
mock.module("@/components/admin/overview/LiveRefresh", { defaultExport: () => createElement("i", { id: "refreshes" }) });
mock.module("@/app/portal/actions", { namedExports: { approvePreviewAction: async () => {}, connectDomainAction: async () => {}, chooseDomainAction: async () => {} } });
(globalThis as { React?: unknown }).React = react;

const { default: GoingLiveSteps } = await import("./GoingLive");
const { stepsFor } = await import("@/server/portal/goingLive");

const going: GoingLive = {
  oldSiteLosses: [],
  previewUrl: "https://acme.vercel.app",
  domain: "acme.com",
  domainShowsOldSite: true,
  settingUpDomain: null,
  dnsHost: "GoDaddy",
  makingChanges: false,
  liveUrl: "https://acme.vercel.app",
  records: [{ host: "acme.com", type: "A", name: "@", value: "76.76.21.21" }],
  emailCheck: "safe",
  oldRecords: [{ type: "A", name: "@", value: "203.0.113.9" }],
  partlyMoved: false,
  launchQueuedBehind: false,
  oneClickAt: null,
  launchFailed: false,
  steps: { changes: "done", live: "done", domain: "current" },
};

const render = (fields: Partial<GoingLive>) => renderToStaticMarkup(createElement(GoingLiveSteps, { going: { ...going, ...fields }, slug: "acme", name: "Acme" }));
const visibleText = (html: string) => html.replace(/<[^>]+>/g, " ");

test("the settings to add and the old ones to delete are both listed", () => {
  const html = render({});
  assert.match(html, /76\.76\.21\.21/);
  assert.match(html, /Delete the old settings[\s\S]*203\.0\.113\.9/);
  // A company's own button may be called Add Record. Our words never say it.
  assert.doesNotMatch(visibleText(render({ dnsHost: null })), /\brecords?\b/i);
});

test("an email at risk gets no table, button or promise", () => {
  const html = render({ emailCheck: "at-risk", records: [] });
  assert.doesNotMatch(html, /<table|keeps working|Connect at/);
  assert.match(html, /so we&#x27;ll move your email first/);
});

test("a failed check asks for a reload", () => {
  assert.match(render({ emailCheck: "unknown", records: [] }), /Reload this page in a minute/);
});

test("a waiting step is muted by colour, not faded", () => {
  assert.doesNotMatch(render({ steps: { changes: "done", live: "current", domain: "waiting" } }), /opacity-55/);
});

test("a launch that waits for another says so", () => {
  const steps = { changes: "done", live: "current", domain: "waiting" } as const;
  assert.match(render({ steps, launchQueuedBehind: true }), /next in line/);
  assert.match(render({ steps }), /updates by itself/);
});

test("the page refreshes only while something is on its way without the owner", () => {
  const goingLive = { changes: "done", live: "current", domain: "waiting" } as const;
  const theirTurn = { changes: "current", live: "waiting", domain: "waiting" } as const;
  assert.match(render({ steps: goingLive }), /refreshes/);
  assert.match(render({ steps: theirTurn, makingChanges: true }), /refreshes/);
  assert.doesNotMatch(render({ steps: goingLive, launchFailed: true }), /refreshes/);
  assert.doesNotMatch(render({ steps: theirTurn }), /refreshes/);
  assert.doesNotMatch(render({}), /refreshes/);
});

test("a failed relaunch leaves a launched site live", () => {
  const failed = { status: "failed" as const, liveUrl: "https://acme.vercel.app", domainConnected: false };
  assert.deepEqual(stepsFor(failed, "acme.com", new Date()), { changes: "done", live: "done", domain: "current" });
  assert.deepEqual(stepsFor(null, "acme.com", new Date()), { changes: "done", live: "done", domain: "done" });
});

test("what the old website did is listed before the domain settings, and hidden when there is nothing", () => {
  const html = render({ oldSiteLosses: ["Calendly isn't linked on your new website yet."] });
  assert.match(html, /Not on your new website[\s\S]*Calendly[\s\S]*76\.76\.21\.21/);
  assert.match(render({ oldSiteLosses: ["The message form."], emailCheck: "at-risk", records: [] }), /The message form\./);
  assert.doesNotMatch(render({}), /Not on your new website/);
});

test("until the domain is connected, each step says it still shows the old website", () => {
  const until = /acme\.com keeps showing your old website until you connect it in step 3/;
  const waiting = { live: "waiting", domain: "waiting" } as const;
  assert.match(visibleText(render({ steps: { changes: "current", ...waiting } })), until);
  assert.match(visibleText(render({ steps: { changes: "done", live: "current", domain: "waiting" } })), until);
  assert.match(visibleText(render({})), /acme\.com still see your old website until you connect the domain/);
  assert.doesNotMatch(render({ domain: null, steps: { changes: "current", ...waiting } }), /old website|step 3|temporary/);
});

test("the steps are written for the company that holds the domain", () => {
  assert.match(visibleText(render({})), /Sign in at GoDaddy[\s\S]*Choose acme\.com, then the DNS tab/);
  const wix = visibleText(render({ dnsHost: "Wix" }));
  assert.match(wix, /Manage DNS Records[\s\S]*leave blank/);
  // Cloudflare's public answers are its own addresses, so the owner wouldn't find ours in the list.
  const cloudflare = visibleText(render({ dnsHost: "Cloudflare" }));
  assert.match(cloudflare, /DNS only/);
  assert.doesNotMatch(cloudflare, /203\.0\.113\.9/);
});

test("a company we have no steps for gets general ones, and an unknown one its server's name", () => {
  assert.match(visibleText(render({ dnsHost: "Hover" })), /Sign in\s+at Hover\s+and open the DNS settings/);
  assert.match(visibleText(render({ dnsHost: "ns1.dmmhosts.com" })), /company that manages your domain[\s\S]*ns1\.dmmhosts\.com[\s\S]*76\.76\.21\.21/);
});

test("a domain the owner chose since shows no settings until the website is ready for it", () => {
  const html = render({ domain: "other.com", domainShowsOldSite: false, records: [], settingUpDomain: "working" });
  assert.match(html, /getting it ready for other\.com/);
  assert.match(html, /refreshes/);
  assert.doesNotMatch(html, /<table|Use a different domain/);
  assert.match(render({ records: [], settingUpDomain: "failed" }), /We&#x27;ve been told/);
});

test("a domain that never showed their old website isn't said to", () => {
  assert.doesNotMatch(visibleText(render({ domain: "other.com", domainShowsOldSite: false })), /still see your old website/);
});
