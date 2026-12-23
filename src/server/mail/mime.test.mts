/**
 * Which part of a reply is quoted history.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

mock.module("server-only", {});
const { withoutQuotedHistory } = await import("./mime");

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
