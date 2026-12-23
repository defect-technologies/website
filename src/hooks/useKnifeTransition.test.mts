import assert from "node:assert/strict";
import { test } from "node:test";
import { cover, holdInk } from "./useKnifeTransition";

const TRANSPARENT = "rgba(0, 0, 0, 0)";
const INK = "rgb(23, 22, 26)";

/** Stand-ins for the headline, its image and its canvas, recording what was done to them. */
function scene({ loads = true, ink = TRANSPARENT } = {}) {
  const attributes: string[] = [];
  const canvasUse: string[] = [];
  const words = { setAttribute: (name: string) => attributes.push(name) };
  const painting = {
    style: { opacity: "0" },
    decode: () => (loads ? Promise.resolve() : Promise.reject(new Error("broken"))),
    closest: () => words,
  };
  const canvas = { clientWidth: 10, clientHeight: 10, width: 10, height: 10, getContext: () => (canvasUse.push("context"), null) };
  Object.assign(globalThis, { window: { devicePixelRatio: 1 }, getComputedStyle: () => ({ color: ink }) });
  const change = { painting: painting as never, canvas: canvas as never, shown: true, animate: true };
  return { attributes, canvasUse, painting, change };
}

const run = () => ({ cancelled: false, stop: () => {} });

test("a painting that will not load never covers the words", async () => {
  const { attributes, painting, change } = scene({ loads: false });
  assert.equal(await cover(change, run()), false);
  assert.deepEqual(attributes, []);
  assert.equal(painting.style.opacity, "0");
});

test("words already printed are covered by the finished painting, without the knife", async () => {
  const { attributes, canvasUse, painting, change } = scene({ ink: INK });
  assert.equal(await cover(change, run()), true);
  assert.deepEqual(attributes, ["data-covered"]);
  assert.equal(painting.style.opacity, "1");
  assert.equal(canvasUse.length, 1, "only the closing clear touches the canvas");
});

test("when the drips cannot be fetched the finished painting shows", async () => {
  Object.assign(globalThis, { Image: class { decode = () => Promise.reject(new Error("offline")); } });
  const { painting, change } = scene();
  assert.equal(await cover({ ...change, drips: { dry: "dry.webp", drips: "drips.webp" } }, run()), true);
  assert.equal(painting.style.opacity, "1");
});

/** A headline whose computed colour is `ink`, keeping the attributes set on it. */
function headline(ink: string) {
  const attributes = new Set<string>();
  Object.assign(globalThis, { getComputedStyle: () => ({ color: ink }) });
  const words = { setAttribute: (name: string) => attributes.add(name), removeAttribute: (name: string) => attributes.delete(name) };
  return { attributes, words: words as never };
}

test("words waiting to be seen are held, so their painting can still be knifed in", () => {
  const { attributes, words } = headline(TRANSPARENT);
  const release = holdInk(words);
  assert.deepEqual([...attributes], ["data-held"]);
  release?.();
  assert.equal(attributes.size, 0);
});

test("words already printed are never hidden again", () => {
  const { attributes, words } = headline(INK);
  assert.equal(holdInk(words), undefined);
  assert.equal(attributes.size, 0);
});
