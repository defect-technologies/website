import assert from "node:assert/strict";
import { test } from "node:test";
import { ownedDomainOf, websiteKey } from "./ownedDomain";

test("a business's own domain is theirs to launch on", () => {
  assert.equal(ownedDomainOf({ website: "https://www.joesplumbing.com/home" }), "joesplumbing.com");
  assert.equal(ownedDomainOf({ website: "joes.com.au" }), "joes.com.au");
  assert.equal(ownedDomainOf({ website: "https://shop.joesplumbing.com", email: "joe@joesplumbing.com" }), "shop.joesplumbing.com");
});

test("an address a site builder or link page hands out is not the owner's", () => {
  const hosted = [
    "https://io31pilf.wixsite.com/hideawaylandscaping",
    "https://joes.square.site",
    "https://joes-bakery.myshopify.com",
    "https://joes.webflow.io",
    "https://joes.carrd.co",
    "https://joes.godaddysites.com",
    "https://joes.squarespace.com",
    "https://joes.weebly.com",
    "https://joes.wordpress.com",
    "https://joes.business.site",
    "https://linktr.ee/joesbakery",
    "https://www.facebook.com/joesbakery",
    "https://sites.google.com/view/joes",
  ];
  for (const website of hosted) assert.equal(ownedDomainOf({ website, email: "joe@gmail.com" }), null, website);
});

test("no website is no domain", () => {
  assert.equal(ownedDomainOf({ website: "" }), null);
  assert.equal(ownedDomainOf({ website: "http://192.168.1.1" }), null);
});

test("a page on a shared site is told apart by its path", () => {
  assert.equal(websiteKey("https://www.facebook.com/JoesBakery/"), "facebook.com/joesbakery");
  assert.equal(websiteKey("sites.google.com/view/a"), "sites.google.com/view/a");
  assert.notEqual(websiteKey("https://sites.google.com/view/a"), websiteKey("https://sites.google.com/view/b"));
  assert.equal(websiteKey("https://facebook.com/profile.php?id=42&ref=x"), "facebook.com/profile.php?id=42");
  assert.equal(websiteKey("https://facebook.com/"), "");
  assert.equal(websiteKey("https://www.joesbakery.com/menu"), "joesbakery.com");
  assert.equal(websiteKey(""), "");
});
