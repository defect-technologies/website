/**
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { lossSentence } from "./oldSiteLosses";

test("each loss reads as a plain sentence", () => {
  const sentences: [string, string, string][] = [
    ["contact-form", "Contact form", "The message form on your current website. Visitors will call or email you instead."],
    ["ordering", "DoorDash", "DoorDash isn't linked on your new website yet."],
    ["booking", "Booking page on your current website", "Booking page on your current website. It stops working when your domain moves."],
    ["email-signup", "Email signup", "The email signup box on your current website."],
    ["tracking", "Google Analytics", "Google Analytics tracking stops counting when your new website goes live."],
    ["document", "Menu", 'The document called "Menu" isn\'t on your new website.'],
  ];
  for (const [kind, name, sentence] of sentences) assert.equal(lossSentence({ kind, name }), sentence);
});

test("a kind the admin doesn't know is its name alone", () => {
  assert.equal(lossSentence({ kind: "constructor", name: "Gift card shop" }), "Gift card shop");
});
