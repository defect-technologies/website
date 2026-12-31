/** The refund clause carries the money-back guarantee under the number the clause itself cites, and the Terms name the seller. */
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import * as react from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("server-only", { namedExports: {} });
for (const name of ["SiteNav", "SiteFooter", "PaintedHeadline"]) mock.module(`@/components/${name}`, { defaultExport: () => null });
(globalThis as { React?: unknown }).React = react;

const { default: TermsPage } = await import("./page");
const html = renderToStaticMarkup(react.createElement(TermsPage));
const clause = (id: string) => html.slice(html.indexOf(`id="${id}"`)).replace(/^[^>]*>/, "").replace(/<[^>]+>/g, "");

test("the refunds clause is 4.7 and gives a first-time client seven days", () => {
  const refunds = clause("fees-7");
  assert.match(refunds, /^\s*4\.7\s*Refunds/);
  assert.match(refunds, /within seven \(7\) days after Client’s first payment/);
  assert.match(refunds, /Except as provided in this Section 4\.7 or elsewhere in these Terms/);
});

test("the clause it overrides is the one on cancellation", () => {
  assert.match(clause("termination-2"), /^\s*13\.2\s*Cancellation by Client/);
});

test("the Terms name the seller", () => {
  assert.match(html, /California general partnership/);
});
