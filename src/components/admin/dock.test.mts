import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DockSpoken } from "./dock";
import { noticeAfter } from "./review/useReviewNotice";

const notice = { text: "Still connecting to the preview.", bad: true };
const spoken = (listening: boolean) => renderToStaticMarkup(createElement(DockSpoken, { spoken: "Make the logo bigger", listening, notice }));

test("what is being said shows over an old notice, which returns once the talking ends", () => {
  assert.match(spoken(true), /Make the logo bigger/);
  assert.doesNotMatch(spoken(true), /Still connecting/);
  assert.match(spoken(false), /Still connecting/);
});

test("a notice about the moment clears by itself, and any notice clears on talking or typing", () => {
  const passing = { ok: false, message: "Still connecting.", passing: true };
  const result = { ok: false, message: "That didn't reach us." };
  for (const event of ["connected", "waited"] as const) {
    assert.equal(noticeAfter(passing, event), null);
    assert.equal(noticeAfter(result, event), result);
  }
  assert.equal(noticeAfter(result, "talked-or-typed"), null);
});
