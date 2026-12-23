import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const link = (props: Record<string, unknown>) => createElement("a", props);
mock.module("next/link", { defaultExport: Object.assign(link, { default: link, useLinkStatus: () => ({ pending: false }) }) });
mock.module("next/navigation", { namedExports: { usePathname: () => "/", useSearchParams: () => "", useRouter: () => ({}), unstable_rethrow: () => {} } });

const { default: PhoneChooser } = await import("./PhoneChooser");

const action = async () => {};
const chooser = (pager: { at: number; of: number; previous: string | null; next: string | null } | null) =>
  renderToStaticMarkup(createElement(PhoneChooser, { boardId: "b", businessName: "Marigold Bakery", website: "", options: [], revision: null, actions: { choose: action, revise: action, redraw: action }, close: { href: "/admin", label: "Close" }, pager }));

test("on a phone a founder can step to the designs of the next business", () => {
  assert.match(chooser({ at: 1, of: 3, previous: null, next: "/admin/designs/next" }), /href="\/admin\/designs\/next"[^>]*aria-label="Next business"|aria-label="Next business"[^>]*href="\/admin\/designs\/next"/);
  assert.doesNotMatch(chooser({ at: 1, of: 1, previous: null, next: null }), /Next business/);
  assert.doesNotMatch(chooser(null), /Next business/);
});
