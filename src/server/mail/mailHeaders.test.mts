/**
 * Telling mail a program sent from mail a person wrote.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { automaticKind } from "./mailHeaders";

const DAEMON = "mailer-daemon@googlemail.com";

describe("automaticKind", () => {
  it("knows a delivery failure", () => {
    assert.equal(automaticKind([{ name: "X-Failed-Recipients", value: "owner@shop.example" }], "Delivery Status Notification (Failure)", DAEMON), "bounce");
    assert.equal(automaticKind([{ name: "Content-Type", value: 'multipart/report; report-type=delivery-status; boundary="x"' }], "Undeliverable", "postmaster@shop.example"), "bounce");
  });

  it("does not call a delay a failure", () => {
    assert.equal(automaticKind([], "Delivery Status Notification (Delay)", DAEMON), "auto");
  });

  it("knows an automatic reply by its headers or its subject", () => {
    assert.equal(automaticKind([{ name: "Auto-Submitted", value: "auto-replied" }], "Re: hello", "owner@shop.example"), "auto");
    assert.equal(automaticKind([], "Automatic reply: hello", "owner@shop.example"), "auto");
  });

  it("leaves a person's mail alone", () => {
    assert.equal(automaticKind([{ name: "Auto-Submitted", value: "no" }], "Re: hello", "thebouncehouse@shop.example"), "");
  });
});
