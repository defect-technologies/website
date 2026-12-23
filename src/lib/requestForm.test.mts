import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRequest } from "./requestForm";

function formWith(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

const COMPLETE = { businessName: "Sunrise Bakery", name: "Maria", email: "Maria@Example.com ", website: "sunrisebakery.com", about: "" };

test("a bare domain is accepted and gets https:// in front", () => {
  const checked = checkRequest(formWith(COMPLETE));
  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.equal(checked.values.website, "https://sunrisebakery.com");
    assert.equal(checked.values.email, "maria@example.com");
  }
});

test("an address that already has its scheme keeps it", () => {
  const checked = checkRequest(formWith({ ...COMPLETE, website: "http://sunrisebakery.com/menu" }));
  assert.equal(checked.ok && checked.values.website, "http://sunrisebakery.com/menu");
});

test("an empty form names every required field and leaves the optional one alone", () => {
  const checked = checkRequest(new FormData());
  assert.equal(checked.ok, false);
  if (!checked.ok) assert.deepEqual(Object.keys(checked.errors).sort(), ["businessName", "email", "name", "website"]);
});

test("a website without a dot in its host is rejected", () => {
  const checked = checkRequest(formWith({ ...COMPLETE, website: "sunrisebakery" }));
  assert.equal(checked.ok, false);
  if (!checked.ok) assert.match(checked.errors.website ?? "", /sunrisebakery\.com/);
});

test("an email address, a placeholder word and a mistyped host are not websites", () => {
  for (const website of ["a@b.com", "none", "none.", "joes,com", "192.168.0.1"]) {
    assert.equal(checkRequest(formWith({ ...COMPLETE, website })).ok, false, website);
  }
});

test("a full stop after the address is dropped, and a social page counts", () => {
  const website = (typed: string) => {
    const checked = checkRequest(formWith({ ...COMPLETE, website: typed }));
    return checked.ok && checked.values.website;
  };
  assert.equal(website("sunrisebakery.com."), "https://sunrisebakery.com");
  assert.equal(website("facebook.com/joes"), "https://facebook.com/joes");
});
