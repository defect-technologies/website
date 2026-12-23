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
mock.module("@/app/portal/actions", { namedExports: { approvePreviewAction: async () => {}, connectDomainAction: async () => {} } });
(globalThis as { React?: unknown }).React = react;

const { default: GoingLiveSteps } = await import("./GoingLive");
const { stepsFor } = await import("@/server/portal/goingLive");

const going: GoingLive = {
  oldSiteLosses: [],
  previewUrl: "https://acme.vercel.app",
  domain: "acme.com",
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
  assert.match(html, /Delete these old ones[\s\S]*203\.0\.113\.9/);
  assert.doesNotMatch(visibleText(html), /\brecords?\b/i);
});

test("an email at risk gets no table, button or promise", () => {
  const html = render({ emailCheck: "at-risk", records: [] });
  assert.doesNotMatch(html, /<table|<button|keeps working/);
  assert.match(html, /so we&#x27;ll move it first/);
});

test("a failed check asks for a reload", () => {
  assert.match(render({ emailCheck: "unknown", records: [] }), /Reload this page in a minute/);
});

test("a waiting step is muted by colour, not faded", () => {
  assert.doesNotMatch(render({ steps: { changes: "done", live: "current", domain: "waiting" } }), /opacity-55/);
});

test("a launch that waits for another build says so", () => {
  const steps = { changes: "done", live: "current", domain: "waiting" } as const;
  assert.match(render({ steps, launchQueuedBehind: true }), /next in line/);
  assert.match(render({ steps }), /about ten minutes/);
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
