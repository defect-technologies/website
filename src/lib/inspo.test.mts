import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { imageFilesIn, inspoFolder, shrunkSize } from "./inspo";

describe("shrunkSize", () => {
  it("brings the longest edge down to the limit and keeps the shape", () => {
    assert.deepEqual(shrunkSize(4032, 3024), { width: 2000, height: 1500 });
    assert.deepEqual(shrunkSize(1170, 2532), { width: 924, height: 2000 });
  });

  it("never enlarges a small photo", () => {
    assert.deepEqual(shrunkSize(800, 600), { width: 800, height: 600 });
  });
});

describe("imageFilesIn", () => {
  it("keeps only images", () => {
    const files = [new File(["x"], "shot.png", { type: "image/png" }), new File(["x"], "notes.pdf", { type: "application/pdf" })];
    assert.deepEqual(imageFilesIn(files).map((file) => file.name), ["shot.png"]);
  });
});

it("keeps each lead's photos in its own folder", () => {
  assert.equal(inspoFolder("abc"), "inspo/abc/");
});
