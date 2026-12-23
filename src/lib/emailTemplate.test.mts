import assert from "node:assert/strict";
import { test } from "node:test";
import { buildersPhrase, fillTemplate, DEFAULT_SETTINGS, strayBraces, templateProblems } from "./emailTemplate";

test("a business on one of the three builders hears its own first", () => {
  assert.equal(buildersPhrase("WordPress"), "WordPress, Wix and Squarespace");
  assert.equal(buildersPhrase("wix"), "Wix, WordPress and Squarespace");
  assert.equal(buildersPhrase(" Squarespace "), "Squarespace, WordPress and Wix");
});

test("another builder goes first, ahead of the three", () => {
  assert.equal(buildersPhrase("GoDaddy"), "GoDaddy, WordPress, Wix and Squarespace");
});

test("an AI builder is named without the site audit's prefix", () => {
  assert.equal(buildersPhrase("AI builder: Lovable"), "Lovable, WordPress, Wix and Squarespace");
});

test("without a known builder the email names Wix and Squarespace", () => {
  for (const platform of ["", "Custom or unknown", "unknown", "None"]) assert.equal(buildersPhrase(platform), "Wix and Squarespace");
});

test("a label describing the site is not named as a builder", () => {
  for (const platform of ["AI-written (chatbot)", "AI-written or free host (github.io)", "Directory listing (yelp.com)"]) {
    assert.equal(buildersPhrase(platform), "Wix and Squarespace");
  }
});

test("the placeholder fills in a sentence", () => {
  const sentence = "We're a team of designers and web developers based in California who got fed up with {builders}.";
  assert.equal(fillTemplate(sentence, { builders: buildersPhrase("Wix") }), "We're a team of designers and web developers based in California who got fed up with Wix, WordPress and Squarespace.");
});

test("a misspelt variable, a spaced one and a missing preview link are all named", () => {
  assert.deepEqual(strayBraces("Hi {first name}, see { link } at {price}"), ["{first name}", "{ link }"]);
  assert.deepEqual(templateProblems({ followUp: "Hi {first name}, see { link }" }), [
    "The follow-up has a variable that we can't fill: {first name}, { link }",
    "Put {link} in the follow-up.",
  ]);
  assert.deepEqual(templateProblems(DEFAULT_SETTINGS), []);
});
