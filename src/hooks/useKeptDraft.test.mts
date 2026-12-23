import assert from "node:assert/strict";
import { test } from "node:test";
import { restore } from "./useKeptDraft";

const kept = JSON.stringify({ base: { subject: "Hello" }, value: { subject: "Hello there" } });

test("a kept draft comes back only over the text it was typed on", () => {
  assert.deepEqual(restore(kept, { subject: "Hello" }), { value: { subject: "Hello there" } });
  assert.equal(restore(kept, { subject: "Hello there" }), null, "saved");
  assert.equal(restore(kept, { subject: "Their edit" }), null, "the other founder changed it");
  assert.equal(restore(null, "a"), null);
  assert.equal(restore("not json", "a"), null);
});
