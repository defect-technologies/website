import assert from "node:assert/strict";
import { test } from "node:test";
import { answerOf, sendRefusal } from "./previewLiveness";

test("Vercel's answers for a deleted or unknown deployment mean the preview is gone", () => {
  assert.equal(answerOf(410, "DEPLOYMENT_DELETED").state, "gone");
  assert.equal(answerOf(404, "DEPLOYMENT_NOT_FOUND").state, "gone");
  assert.equal(answerOf(404, null).state, "gone");
  assert.equal(answerOf(502, "DEPLOYMENT_NOT_FOUND").state, "gone", "the error code says so whatever the status");
});

test("a page or a redirect is up, and anything else may pass", () => {
  assert.equal(answerOf(200, null).state, "up");
  assert.equal(answerOf(308, null).state, "up");
  assert.equal(answerOf(401, null).state, "unreachable", "a sign-in wall is not a page an owner can see, but it is not gone");
  assert.equal(answerOf(503, null).state, "unreachable");
});

test("an email is refused with what happened and what comes next", () => {
  const url = "https://shop.vercel.app";
  assert.equal(sendRefusal(url, { state: "up" }), null);
  assert.match(sendRefusal(url, answerOf(410, "DEPLOYMENT_DELETED")) ?? "", /^Nothing was sent: the preview at https:\/\/shop\.vercel\.app is gone \(Vercel answered 410 DEPLOYMENT_DELETED\)/);
  assert.match(sendRefusal(url, { state: "unreachable", why: "it answered 503" }) ?? "", /didn't load \(it answered 503\)\. Try again in a few minutes\.$/);
});
