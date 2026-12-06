import assert from "node:assert/strict";
import { test } from "node:test";
import { coldSenderFor, isStudioAddress } from "./coldSender";

const studio = { id: "studio", email: "hello@defect.tech", isSender: false };
const cold = { id: "cold", email: "brendan@getdefect.com", isSender: false };

test("an address on defect.tech or any of its subdomains is the studio's", () => {
  for (const email of ["hello@defect.tech", "Boris@Defect.Tech", "cold@mail.defect.tech"]) assert.equal(isStudioAddress(email), true, email);
  for (const email of ["brendan@getdefect.com", "hello@defect.technology", "hello@notdefect.tech"]) assert.equal(isStudioAddress(email), false, email);
});

test("a first email needs an inbox a founder marked, and never falls back to the first one connected", () => {
  assert.match(coldSenderFor([studio, cold]).problem ?? "", /No inbox is marked/);
  assert.equal(coldSenderFor([studio, { ...cold, isSender: true }]).mailbox?.id, "cold");
});

test("the studio inbox is refused even when it is marked as the sender", () => {
  const choice = coldSenderFor([{ ...studio, isSender: true }, cold]);
  assert.equal(choice.mailbox, undefined);
  assert.match(choice.problem ?? "", /hello@defect\.tech is on defect\.tech/);
});

test("a follow-up goes from its thread's inbox, and is refused when that inbox is the studio's or is gone", () => {
  const marked = { ...cold, isSender: true };
  assert.equal(coldSenderFor([studio, marked], "cold").mailbox?.id, "cold");
  assert.match(coldSenderFor([studio, marked], "studio").problem ?? "", /first email went from hello@defect\.tech/);
  assert.match(coldSenderFor([studio, marked], "disconnected").problem ?? "", /isn't connected anymore/);
});
