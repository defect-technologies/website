/** The checkout fills in the email we wrote to, and never one that was only read off the business's old website. */
import assert from "node:assert/strict";
import { mock, test } from "node:test";

mock.module("server-only", { namedExports: {} });
const { checkoutEmail } = await import("./checkoutEmail");

const now = new Date();
const lead = { email: "info@builder.example", ownerEmail: "", firstSentAt: null, repliedAt: null, paidAt: null, source: "lead_finder" as const };

test("an address nobody has written to is left out", () => {
  assert.equal(checkoutEmail(lead), "");
});

test("the address we emailed, or that wrote to us, is filled in", () => {
  assert.equal(checkoutEmail({ ...lead, firstSentAt: now }), lead.email);
  assert.equal(checkoutEmail({ ...lead, repliedAt: now }), lead.email);
  assert.equal(checkoutEmail({ ...lead, source: "request" }), lead.email);
});

test("the owner's address comes first, until they have an account to protect", () => {
  const owned = { ...lead, firstSentAt: now, ownerEmail: "owner@shop.example" };
  assert.equal(checkoutEmail(owned), "owner@shop.example");
  assert.equal(checkoutEmail({ ...owned, paidAt: now }), lead.email);
});
