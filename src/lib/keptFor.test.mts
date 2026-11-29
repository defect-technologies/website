/**
 * A value from an outside service is kept for a short time and asked for again after that.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { keptFor } from "./keptFor";

function counted<Value>(answers: (() => Promise<Value>)[]) {
  let calls = 0;
  const load = () => answers[Math.min(calls++, answers.length - 1)]();
  return { load, calls: () => calls };
}

test("a value is kept until its time is over, then loaded again", async () => {
  let now = 0;
  const source = counted([async () => "first", async () => "second"]);
  const read = keptFor(60, source.load, () => now);
  assert.equal(await read(), "first");
  now = 59_000;
  assert.equal(await read(), "first");
  assert.equal(source.calls(), 1);
  now = 60_000;
  assert.equal(await read(), "second");
  assert.equal(source.calls(), 2);
});

test("a load that fails keeps nothing, so the next caller asks again", async () => {
  const source = counted<string>([async () => Promise.reject(new Error("the service is down")), async () => "answer"]);
  const read = keptFor(60, source.load, () => 0);
  await assert.rejects(read(), /the service is down/);
  assert.equal(await read(), "answer");
  assert.equal(source.calls(), 2);
});

test("callers at the same moment share one load", async () => {
  const source = counted([async () => "answer"]);
  const read = keptFor(60, source.load, () => 0);
  assert.deepEqual(await Promise.all([read(), read(), read()]), ["answer", "answer", "answer"]);
  assert.equal(source.calls(), 1);
});

test("forget drops the kept value", async () => {
  const source = counted([async () => "first", async () => "second"]);
  const read = keptFor(60, source.load, () => 0);
  assert.equal(await read(), "first");
  read.forget();
  assert.equal(await read(), "second");
});
