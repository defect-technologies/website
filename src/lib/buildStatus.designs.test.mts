import assert from "node:assert/strict";
import { test } from "node:test";
import { designParts, stepParts } from "./buildStatus";

test("a job that draws designs has three steps, and its last one is the drawing", () => {
  assert.deepEqual(designParts("1/6 Reading https://example.com"), { done: 1, total: 3, words: "Reading https://example.com" });
  assert.deepEqual(designParts("3/6 Creating site-example"), { done: 3, total: 3, words: "Drawing the designs" });
  assert.deepEqual(designParts(""), { done: 0, total: 3, words: "Starting up" });
});

test("a whole build keeps its six steps", () => {
  assert.deepEqual(stepParts("3/6 Creating site-example"), { done: 3, total: 6, words: "Creating site-example" });
});
