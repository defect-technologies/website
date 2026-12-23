import assert from "node:assert/strict";
import { test } from "node:test";
import { shownCount, visibleRows } from "./paging";

const rows = Array.from({ length: 100 }, (_, index) => ({ id: `row-${index}` }));
const idOf = (row: { id: string }) => row.id;

test("a long list shows its first rows, and the open row after them with its own place", () => {
  const shown = visibleRows(rows, 5, "row-40", idOf);
  assert.deepEqual(shown.map(({ at }) => at), [0, 1, 2, 3, 4, 40]);
});

test("an open row among the first is shown once", () => {
  assert.equal(visibleRows(rows, 5, "row-2", idOf).length, 5);
  assert.equal(visibleRows(rows, 5, null, idOf).length, 5);
});

test("the address cannot show fewer rows than the list starts with", () => {
  assert.equal(shownCount(undefined, 5), 5);
  assert.equal(shownCount("junk", 5), 5);
  assert.equal(shownCount("2", 5), 5);
  assert.equal(shownCount("55", 5), 55);
});
