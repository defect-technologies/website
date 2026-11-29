import assert from "node:assert/strict";
import { test } from "node:test";
import { ownedDomainOf } from "./ownedDomain";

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
