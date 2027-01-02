import assert from "node:assert/strict";
import { test } from "node:test";
import { isMeasuredPath, isRecordedPath } from "./measuredVisit";

test("our own tools are never counted, and everywhere a client goes is", () => {
  for (const path of ["/admin", "/admin/leads/4", "/designer"]) assert.equal(isMeasuredPath(path), false, path);
  for (const path of ["/", "/start", "/welcome/abc", "/portal", "/portal/open", "/edit/open", "/administer"]) assert.equal(isMeasuredPath(path), true, path);
});

test("only the portal is ever recorded", () => {
  for (const path of ["/portal", "/portal/account"]) assert.equal(isRecordedPath(path), true, path);
  for (const path of ["/", "/start", "/welcome/abc", "/edit/open", "/admin", "/portals"]) assert.equal(isRecordedPath(path), false, path);
});
