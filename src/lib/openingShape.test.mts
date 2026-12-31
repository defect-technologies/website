import assert from "node:assert/strict";
import { test } from "node:test";
import { boxBetween, boxWithin, coatDensity, coatOutline, coverBox, largeWordsBox, progressOf, settleEase, transformBetween, type Box } from "./openingShape";

const SCREEN: Box = { left: 0, top: 0, width: 1440, height: 900 };
const PAGE: Box = { left: 670, top: 164, width: 594, height: 371 };

function extent(outline: string): Box {
  const points = [...outline.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map(([, x, y]) => [Number(x), Number(y)]);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

test("progress stays between nothing and everything", () => {
  assert.equal(progressOf(50, 100, 200), 0);
  assert.equal(progressOf(200, 100, 200), 0.5);
  assert.equal(progressOf(900, 100, 200), 1);
});

test("settling starts and ends exactly on its two boxes", () => {
  assert.deepEqual(boxBetween(SCREEN, PAGE, settleEase(0)), SCREEN);
  assert.deepEqual(boxBetween(SCREEN, PAGE, settleEase(1)), PAGE);
});

test("the transform moves one box onto the other", () => {
  assert.equal(transformBetween(SCREEN, { left: 10, top: 20, width: 720, height: 450 }), "translate(10px, 20px) scale(0.5, 0.5)");
});

test("the coat covers the browser window's page on wide and tall screens", () => {
  for (const screen of [SCREEN, { left: 0, top: 0, width: 390, height: 844 }]) {
    const placed = coverBox(screen, PAGE);
    assert.ok(placed.left <= PAGE.left + 1e-6 && placed.top <= PAGE.top + 1e-6);
    assert.ok(placed.width >= PAGE.width - 1e-6 && placed.height >= PAGE.height - 1e-6);
    assert.ok(Math.abs(placed.width / placed.height - screen.width / screen.height) < 1e-9);
    const inside = boxWithin(screen, placed, PAGE);
    assert.ok(Math.abs(inside.width * (placed.width / screen.width) - PAGE.width) < 1e-9);
  }
});

test("the outline fits the window exactly once the paint has come to rest", () => {
  assert.deepEqual(extent(coatOutline(PAGE, 16, 0)), PAGE);
});

test("a torn outline never strays further than its roughness", () => {
  const torn = extent(coatOutline(PAGE, 16, 20));
  assert.notDeepEqual(torn, PAGE);
  assert.ok(torn.left >= PAGE.left - 20 && torn.width <= PAGE.width + 40);
  assert.ok(torn.top >= PAGE.top - 20 && torn.height <= PAGE.height + 40);
});

test("the large words fit every screen", () => {
  for (const [width, height] of [[390, 844], [768, 1024], [1440, 900], [1280, 600]]) {
    const words = largeWordsBox({ left: 0, top: 0, width, height }, 1.91);
    assert.ok(words.left > 0 && words.top > 0 && words.width < width && words.height < height);
  }
});

test("the coat never costs more than four million pixels or two per screen pixel", () => {
  for (const [width, height, ratio] of [[390, 844, 3], [768, 1024, 2], [1440, 900, 2], [3840, 2160, 1], [5120, 2880, 2]]) {
    const density = coatDensity({ left: 0, top: 0, width, height }, ratio);
    assert.ok(density <= 2 && density <= ratio);
    assert.ok(width * height * density ** 2 <= 4_000_001);
  }
  assert.equal(coatDensity({ left: 0, top: 0, width: 1280, height: 600 }, 1), 1);
});
