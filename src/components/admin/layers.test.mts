import assert from "node:assert/strict";
import { test } from "node:test";
import { SIDEBAR_LAYER, STUDIO_LAYER } from "./layers";

const depth = (layer: string) => Number(layer.split("z-")[1]);

test("the laptop sidebar covers sticky headings and stays under the review studio", () => {
  assert.ok(depth(SIDEBAR_LAYER) > 10);
  assert.ok(depth(SIDEBAR_LAYER) < depth(STUDIO_LAYER));
});
