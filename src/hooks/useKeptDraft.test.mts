import assert from "node:assert/strict";
import { test } from "node:test";
import { restore } from "./useKeptDraft";

const kept = JSON.stringify({ base: { subject: "Hello" }, value: { subject: "Hello there" } });

test("a kept draft comes back only over the text it was typed on", () => {
  assert.deepEqual(restore(kept, { subject: "Hello" }), { value: { subject: "Hello there" }, rebased: false });
  assert.equal(restore(kept, { subject: "Hello there" }), null, "saved");
  assert.equal(restore(kept, { subject: "Their edit" }), null, "the other founder changed it");
  assert.equal(restore(null, "a"), null);
  assert.equal(restore("not json", "a"), null);
});

test("what is typed while a save runs stays over the saved text", () => {
  const typedOn = JSON.stringify({ base: "old", value: "new words and more", sent: "new words " });
  assert.deepEqual(restore(typedOn, "new words"), { value: "new words and more", rebased: true });
  assert.equal(restore(typedOn, "Their edit"), null);
  assert.equal(restore(JSON.stringify({ base: "old", value: "a\r\n\r\nb ", sent: "a\r\n\r\nb " }), "a\nb"), null, "saved with nothing typed since");
});
