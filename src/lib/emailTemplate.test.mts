import assert from "node:assert/strict";
import { test } from "node:test";
import { buildersPhrase, fillTemplate } from "./emailTemplate";

test("a business on one of the three builders hears its own first", () => {
  assert.equal(buildersPhrase("WordPress"), "WordPress, Wix and Squarespace");
  assert.equal(buildersPhrase("wix"), "Wix, WordPress and Squarespace");
  assert.equal(buildersPhrase(" Squarespace "), "Squarespace, WordPress and Wix");
});

test("another builder goes first, ahead of the three", () => {
  assert.equal(buildersPhrase("GoDaddy"), "GoDaddy, WordPress, Wix and Squarespace");
});

test("without a known builder the email names Wix and Squarespace", () => {
  for (const platform of ["", "Custom or unknown", "unknown", "None"]) assert.equal(buildersPhrase(platform), "Wix and Squarespace");
});

test("the placeholder fills in a sentence", () => {
  const sentence = "We're a team of designers and web developers based in California who got fed up with {builders}.";
  assert.equal(fillTemplate(sentence, { builders: buildersPhrase("Wix") }), "We're a team of designers and web developers based in California who got fed up with Wix, WordPress and Squarespace.");
});
