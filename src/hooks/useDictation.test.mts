import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_NOTE_TEXT } from "@/lib/review";
import { appendPhrase } from "./useDictation";

test("a spoken phrase joins the note as a sentence", () => {
  assert.equal(appendPhrase("Bolder.", "use their red"), "Bolder. Use their red.");
});

test("dictation never makes a note longer than a note may be", () => {
  assert.equal(appendPhrase("x".repeat(MAX_NOTE_TEXT - 3), "use their red").length, MAX_NOTE_TEXT);
});
