/**
 * What an owner may type as the domain they want.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { boughtDomain, nameInSettings, readDomain } from "./ownDomain";

test("a domain is read however it is typed", () => {
  for (const typed of ["acme.com", " Acme.com ", "www.acme.com", "https://www.acme.com/about?x=1", "acme.com."]) assert.deepEqual(readDomain(typed), { domain: "acme.com" }, typed);
  assert.deepEqual(readDomain("shop.acme.co.uk"), { domain: "shop.acme.co.uk" });
});

test("what nobody can own is refused, and so is ours", () => {
  for (const typed of ["", "acme", "acme com", "10.0.0.1", "acme.wixsite.com", "facebook.com", "acme.notatld"]) assert.deepEqual(readDomain(typed), { problem: "invalid" }, typed);
  for (const typed of ["defect.tech", "acme.defect.tech"]) assert.deepEqual(readDomain(typed), { problem: "ours" }, typed);
});

test("a name under a domain is set up in that domain's settings", () => {
  assert.deepEqual([boughtDomain("shop.acme.co.uk"), nameInSettings("shop.acme.co.uk")], ["acme.co.uk", "shop"]);
  assert.deepEqual([boughtDomain("acme.com"), nameInSettings("acme.com")], ["acme.com", "@"]);
});
