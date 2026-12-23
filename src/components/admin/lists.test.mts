/** What the admin's lists and search show: empty states, opened rows, the settings tabs and the search box's answers. */
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const action = async () => {};
mock.module("server-only", { namedExports: {} });
const link = (props: Record<string, unknown>) => createElement("a", props);
mock.module("next/link", { defaultExport: Object.assign(link, { default: link, useLinkStatus: () => ({ pending: false }) }) });
mock.module("next/navigation", { namedExports: { usePathname: () => "/", useSearchParams: () => "", useRouter: () => ({}), unstable_rethrow: () => {} } });
mock.module("../../app/admin/(panel)/requests/actions", { namedExports: { resortRequestAction: action } });

const render = <Props extends object>(component: ComponentType<Props>, props: Props) => renderToStaticMarkup(createElement(component, props));

test("an activity search with no result says so, and an empty log says that", async () => {
  const { default: ActivitySheet } = await import("./overview/ActivitySheet");
  assert.match(render(ActivitySheet, { rows: [], empty: "No entry matches" }), /No entry matches/);
});

test("a dealt-with request opens to what they wrote and what we answered", async () => {
  const { PastRow } = await import("./InboundRows");
  const request = { id: "r", kind: "request", status: "accepted", name: "Ana", businessName: "", email: "ana@example.com", subject: "New site", about: "", body: "We sell flowers.", replyBody: "We start next week.", businessId: null, decidedBy: "", sortedBy: "", reason: "", at: new Date() };
  const markup = render(PastRow, { request: request as never });
  assert.match(markup, /<details/);
  for (const said of ["New site", "We sell flowers.", "Our reply", "We start next week."]) assert.ok(markup.includes(said), said);
  assert.doesNotMatch(markup, /<span[^>]*title=/);
});

test("all six settings tabs wrap onto a phone's width", async () => {
  const { default: SectionTabs } = await import("./settings/SectionTabs");
  const markup = render(SectionTabs, { current: "automation" });
  assert.match(markup, /flex-wrap/);
  assert.doesNotMatch(markup, /overflow-x-auto/);
});

test("the search box never shows the answer to earlier words", async () => {
  const { searchFor } = await import("./SearchBox");
  const answer = { query: "bak", status: "done" as const, hits: [] };
  assert.equal(searchFor("b", answer).status, "idle");
  assert.equal(searchFor("bak", answer).status, "done");
  assert.equal(searchFor("bake", answer).status, "searching");
  assert.equal(searchFor("bak", { ...answer, status: "failed" }).status, "failed");
});

test("a build that failed is not listed as being worked on", async () => {
  const { default: InTheWorks } = await import("./designers/InTheWorks");
  const businesses = [{ id: "a", businessName: "Failed Florist", status: "build_failed" }] as never;
  const markup = render(InTheWorks, { businesses });
  assert.doesNotMatch(markup, /working on these/);
  assert.match(markup, /A founder will decide whether to try again\./);
});
