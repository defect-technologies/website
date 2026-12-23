import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewHref } from "@/components/admin/review/StudioContext";
import { businessPath, pipelinePath, returnPath, reviewPath } from "./adminPaths";

test("a review closes back to the admin page it was opened from, and nowhere else", () => {
  for (const from of [businessPath("0f8b7c1e-1111-2222-3333-444455556666"), pipelinePath("check"), "/admin/pipeline?b=1&period=30"]) assert.equal(returnPath(from), from);
  for (const from of [undefined, "", "//evil.example", "https://evil.example/admin", "/adminx", "/admin//evil.example", "/admin/../designer"]) assert.equal(returnPath(from), "/admin");
});

test("the way back stays on the way to the next preview", () => {
  assert.equal(reviewPath("abc", "/admin/business/abc"), "/admin/review?id=abc&from=%2Fadmin%2Fbusiness%2Fabc");
  const paths = { close: "/admin", closeLabel: "Close", review: "/admin/review", done: "/admin" };
  assert.equal(reviewHref({ ...paths, from: "/admin/business/abc" }, "def"), "/admin/review?id=def&from=%2Fadmin%2Fbusiness%2Fabc");
  assert.equal(reviewHref(paths, "def"), "/admin/review?id=def");
});
