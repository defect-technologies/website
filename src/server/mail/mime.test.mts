/**
 * Which part of a reply is quoted history.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

mock.module("server-only", {});
const { senderCheck, withoutQuotedHistory } = await import("./mime");

describe("withoutQuotedHistory", () => {
  it("keeps a forwarded price list", () => {
    const apple = "Here are the prices.\n\nBegin forwarded message:\n\nOn Monday Sam wrote:\n> Haircut $30";
    assert.equal(withoutQuotedHistory(apple), apple);
    const original = "-----Original Message-----\nHaircut $30";
    assert.equal(withoutQuotedHistory(original, "FW: prices"), original);
  });

  it("cuts an 'On ... wrote:' line that wraps", () => {
    assert.equal(withoutQuotedHistory("Yes\n\nOn Tue, Nov 3, 2026 at 9:00 AM Boris\n<boris@example.com> wrote:\nHi"), "Yes");
  });
});

describe("senderCheck", () => {
  const google = (results: string) => senderCheck(`mx.google.com; ${results}`, "owner@mail.acme.example");

  it("passes on DMARC, or on an aligned signature or envelope sender", () => {
    assert.equal(google("dkim=none; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=acme.example"), "passed");
    assert.equal(google("dkim=pass header.i=@acme.example header.s=a; spf=fail smtp.mailfrom=x@other.example"), "passed");
    assert.equal(google("spf=pass (google.com: domain of owner@mail.acme.example designates 1.2.3.4 as permitted sender) smtp.mailfrom=owner@mail.acme.example"), "passed");
  });

  it("reads the signing domain from header.d too", () => {
    assert.equal(google("dkim=pass header.d=acme.example header.s=a"), "passed");
    assert.equal(google("dkim=pass header.d=other.example header.s=a"), "unverified");
  });

  it("is unverified on a DMARC failure or a signature for another domain", () => {
    assert.equal(google("dkim=pass header.i=@acme.example; dmarc=fail header.from=acme.example"), "unverified");
    assert.equal(google("dkim=pass header.i=@other.example; spf=pass smtp.mailfrom=bounce@other.example"), "unverified");
    assert.equal(google('spf=pass (x; dmarc=pass) smtp.mailfrom="a; dmarc=pass"@other.example'), "unverified");
  });

  it("trusts only Google's own header", () => {
    assert.equal(senderCheck("mx.evil.example; dmarc=pass", "owner@acme.example"), "unverified");
    assert.equal(senderCheck("", "owner@acme.example"), "unverified");
  });
});
